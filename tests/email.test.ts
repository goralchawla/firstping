import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import {
  emailReady, emailSchema, emailStatus, PermanentEmailError, removeEmail, requestCode, sendEmail,
  unsubscribe, unsubscribeToken, verifyCode,
} from "../lib/email.ts";

const address = "a@example.com";
const empty = { email: "", verified: false, pending: false };

function setup(t: TestContext) {
  // Test runner isolates files. Never read credentials or contact the email service.
  process.env.RESEND_API_KEY = "re_mock";
  process.env.FIRSTPING_FROM = "FirstPing <jobs@example.com>";
  process.env.FIRSTPING_URL = "https://jobs.example.com";
  const db = new DatabaseSync(":memory:");
  db.exec(emailSchema);
  t.after(() => db.close());
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const advance = (minutes: number) => { now += minutes * 60_000; };
  const messages: string[] = [];
  const transport = t.mock.method(globalThis, "fetch", async (_: unknown, init: RequestInit) => {
    messages.push(JSON.parse(String(init.body)).text);
    return Response.json({ id: "accepted" });
  });
  const code = () => messages.at(-1)!.match(/\b\d{6}\b/)![0];
  return { db, advance, code, transport };
}

test("verification needs configured delivery, an HTTPS origin and a single valid recipient", async t => {
  const { db, transport } = setup(t);
  assert.ok(emailReady());
  for (const value of ["me", "a@example.com,b@example.com", "x@a.com\nbcc:y@b.com"]) {
    await assert.rejects(requestCode(db, "a", value), /valid email/);
  }
  for (const url of ["http://jobs.example.com", "https://127.0.0.1", "https://x:pass@jobs.example.com", "https://jobs.example.com/path"]) {
    process.env.FIRSTPING_URL = url;
    assert.equal(emailReady(), false);
  }
  process.env.FIRSTPING_URL = "https://jobs.example.com";
  delete process.env.RESEND_API_KEY;
  await assert.rejects(requestCode(db, "a", address), PermanentEmailError);
  assert.equal(transport.mock.callCount(), 0);
  assert.deepEqual(emailStatus(db, "a"), empty);
});

test("codes are one-time and guest-bound, replacing an address stops alerts until verified", async t => {
  const { db, advance, code } = setup(t);
  await requestCode(db, "a", address);
  assert.deepEqual(emailStatus(db, "a"), { email: address, verified: false, pending: true });
  assert.throws(() => unsubscribeToken(db, "a"));
  assert.throws(() => verifyCode(db, "b", code()));
  verifyCode(db, "a", code());
  assert.throws(() => verifyCode(db, "a", code()));
  assert.deepEqual(emailStatus(db, "a"), { email: address, verified: true, pending: false });
  assert.equal(db.prepare("SELECT codeHash FROM email_contacts").get()!.codeHash, null);
  const old = unsubscribeToken(db, "a");
  advance(1);
  await requestCode(db, "a", "new@example.com");
  assert.equal(emailStatus(db, "a").verified, false);
  assert.throws(() => unsubscribeToken(db, "a"));
  verifyCode(db, "a", code());
  const current = unsubscribeToken(db, "a");
  assert.notEqual(old, current);
  unsubscribe(db, old);
  assert.equal(emailStatus(db, "a").email, "new@example.com");
  await requestCode(db, "b", "b@example.com");
  verifyCode(db, "b", code());
  unsubscribe(db, current);
  unsubscribe(db, current);
  assert.deepEqual(emailStatus(db, "a"), empty);
  assert.equal(emailStatus(db, "b").verified, true);
  removeEmail(db, "b");
  assert.deepEqual(emailStatus(db, "b"), empty);
});

test("verification limits requests, guesses and lifetime even on guest changes", async t => {
  const { db, advance, code } = setup(t);
  await requestCode(db, "a", address);
  await assert.rejects(requestCode(db, "b", address.toUpperCase()), /Too many/);
  await assert.rejects(requestCode(db, "a", "other@example.com"), /Too many/);
  for (let i = 0; i < 5; i++) assert.throws(() => verifyCode(db, "a", "000000"));
  assert.throws(() => verifyCode(db, "a", code()));
  assert.equal(emailStatus(db, "a").pending, false);
  for (let i = 0; i < 4; i++) {
    advance(1);
    await requestCode(db, "a", address);
  }
  advance(10);
  assert.throws(() => verifyCode(db, "a", code()));
  await assert.rejects(requestCode(db, "a", address), /Too many/);
  advance(60);
  await requestCode(db, "a", address);
  verifyCode(db, "a", code());
});

test("failed requests do not verify or recreate contacts after removal", async t => {
  const { db, advance, code, transport } = setup(t);
  await requestCode(db, "a", address);
  verifyCode(db, "a", code());
  advance(1);
  transport.mock.mockImplementationOnce(async () => Response.json({ message: address }, { status: 403 }));
  await assert.rejects(requestCode(db, "a", "other@example.com"), PermanentEmailError);
  assert.deepEqual(emailStatus(db, "a"), { email: address, verified: true, pending: false });
  advance(1);
  const pending = requestCode(db, "a", "other@example.com");
  removeEmail(db, "a");
  await assert.rejects(pending, /cancelled/);
  assert.deepEqual(emailStatus(db, "a"), empty);
});

test("Resend gets the same key and body on retries, with safe temporary and permanent errors", async t => {
  const { transport } = setup(t);
  const send = () => sendEmail(address, "A job", "Job details", "jobs/123");
  for (const status of [429, 503, 409, 422]) {
    transport.mock.mockImplementationOnce(async () => Response.json({
      name: status === 409 ? "concurrent_idempotent_requests" : "validation_error", message: address,
    }, { status }));
    await assert.rejects(send(), e => e instanceof Error && !e.message.includes(address)
      && (e instanceof PermanentEmailError) === (status === 422));
  }
  await send();
  for (const { arguments: [url, init] } of transport.mock.calls) {
    assert.equal(url, "https://api.resend.com/emails");
    assert.ok(init);
    assert.equal(new Headers(init.headers).get("Idempotency-Key"), "jobs/123");
    assert.deepEqual(JSON.parse(String(init.body)), {
      from: "FirstPing <jobs@example.com>", to: [address], subject: "A job", text: "Job details",
    });
  }
});
