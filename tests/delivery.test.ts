import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { collect, inbox, savePersonalProfile, personalProfile, type Settings } from "../lib/alerts.ts";
import { deliver } from "../lib/delivery.ts";
import { unsubscribe } from "../lib/email.ts";
import type { Listing } from "../lib/feeds.ts";
import { openDatabase, recordSync, type Employer } from "../lib/store.ts";

const employer: Employer = {
  id: "acme", board: "acme", company: "Acme", provider: "greenhouse", hosts: ["jobs.example"],
};
const job: Listing = {
  externalId: "7", title: "Data Analyst", location: "Pune", description: "Uses SQL",
  publishedAt: null, mode: null, type: null, url: "https://jobs.example/7",
};
const settings: Settings = {
  roles: ["Data Analyst"], skills: [], location: "", type: "", mode: "", earlyCareer: true,
  experience: null, graduation: null, instant: false, daily: true, time: "09:00", zone: "Asia/Kolkata", email: true,
};
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 21, 0, minutes)).toISOString();
const token = "a".repeat(64);

async function setup(t: TestContext) {
  process.env.RESEND_API_KEY = "re_mock";
  process.env.FIRSTPING_FROM = "alerts@example.com";
  process.env.FIRSTPING_URL = "https://jobs.example.com";
  const transport = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "accepted" }));
  const db = openDatabase(":memory:");
  t.after(async () => (await db.close()));
  (await db.prepare("INSERT INTO email_contacts(owner,email,verified,token) VALUES ('guest','a@example.com',1,?)").run(token));
  (await savePersonalProfile(db, "guest", settings, true, at(0)));
  (await recordSync(db, employer, { jobs: [job] }, at(1)));
  (await collect(db, at(1), true));
  const status = async () => (await inbox(db, "guest"))[0].status;
  return { db, transport, status };
}

test("a retry keeps the original payload and key even after an edit, without duplicate sends", async t => {
  const { db, transport, status } = (await setup(t));
  transport.mock.mockImplementationOnce(async () => Response.json({}, { status: 503 }));
  await deliver(db, at(1));
  assert.equal((await status()), "retry");
  (await recordSync(db, employer, { jobs: [{ ...job, title: "Data Analyst I" }] }, at(2)));
  await deliver(db, at(2));
  assert.equal(transport.mock.callCount(), 1);
  await Promise.all([deliver(db, at(3)), deliver(db, at(3))]);
  await deliver(db, at(10));
  assert.equal((await status()), "sent");
  assert.equal(transport.mock.callCount(), 2);
  const [first, retry] = transport.mock.calls.map(call => call.arguments[1]!);
  const key = (request: RequestInit) => new Headers(request.headers).get("Idempotency-Key");
  assert.ok(key(first));
  assert.equal(key(first), key(retry));
  assert.equal(first.body, retry.body);
  const message = JSON.parse(String(first.body));
  assert.deepEqual(message.to, ["a@example.com"]);
  assert.ok(message.text.includes(job.url));
  assert.ok(message.text.includes("/unsubscribe#" + token));
  const batch = (await db.prepare("SELECT body,contact FROM batches").get())!;
  assert.equal(batch.body, null);
  assert.equal(batch.contact, null);
});

for (const reason of ["pause", "unsubscribe", "address change", "job closure"]) {
  test(`no more deliveries after ${reason}`, async t => {
    const { db, transport, status } = (await setup(t));
    transport.mock.mockImplementationOnce(async () => { throw new Error("timeout"); });
    await deliver(db, at(1));
    assert.equal((await status()), "retry");
    if (reason === "pause") (await savePersonalProfile(db, "guest", settings, false, at(2)));
    if (reason === "unsubscribe") {
      (await unsubscribe(db, token));
      assert.equal((await personalProfile(db, "guest"))?.settings.email, false);
    }
    if (reason === "address change") {
      (await db.prepare("UPDATE email_contacts SET email='b@example.com',token=?").run("b".repeat(64)));
    }
    if (reason === "job closure") (await recordSync(db, employer, { jobs: [] }, at(2)));
    await deliver(db, at(4));
    assert.equal((await status()), "cancelled");
    assert.equal(transport.mock.callCount(), 1);
  });
}

test("permanent rejections stop after one attempt", async t => {
  const { db, transport, status } = (await setup(t));
  transport.mock.mockImplementationOnce(async () => Response.json({}, { status: 422 }));
  await deliver(db, at(1));
  await deliver(db, at(10));
  assert.equal((await status()), "failed");
  assert.equal(transport.mock.callCount(), 1);
});

test("an uncertain send is never replayed beyond the provider's idempotency window", async t => {
  const { db, transport, status } = (await setup(t));
  transport.mock.mockImplementationOnce(async () => Response.json({}, { status: 429 }));
  await deliver(db, at(1));
  await deliver(db, at(24 * 60 + 1));
  assert.equal((await status()), "failed");
  assert.equal(transport.mock.callCount(), 1);
});

test("an in-flight provider failure cannot revive a cancelled send", async t => {
  const { db, transport, status } = (await setup(t));
  transport.mock.mockImplementationOnce(async () => {
    (await savePersonalProfile(db, "guest", settings, false, at(2)));
    return Response.json({}, { status: 503 });
  });
  await deliver(db, at(1));
  assert.equal((await status()), "cancelled");
  await deliver(db, at(9));
  assert.equal(transport.mock.callCount(), 1);
});

test("a change in mandatory experience prevents delivery on a retry", async t => {
  const { db, transport, status } = (await setup(t));
  transport.mock.mockImplementationOnce(async () => Response.json({}, { status: 503 }));
  await deliver(db, at(1));
  (await recordSync(db, employer, { jobs: [{ ...job, description: "Minimum 5 years of experience required." }] }, at(2)));
  await deliver(db, at(4));
  assert.equal((await status()), "cancelled");
  assert.equal(transport.mock.callCount(), 1);
});
