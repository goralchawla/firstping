import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  batchJobs, collect, inbox, preview, saveSubscription, subscription, unread, type Settings,
} from "../lib/alerts.ts";
import { catalog, change } from "../lib/catalog.ts";
import type { Listing } from "../lib/feeds.ts";
import { openDatabase, recordSync, type Employer } from "../lib/store.ts";

const employer: Employer = {
  id: "acme", company: "Acme", board: "acme", provider: "greenhouse", hosts: ["jobs.example"],
};
const settings: Settings = {
  roles: ["Software Engineer"], skills: ["Python"], location: "Pune", type: "Internship",
  mode: "", experience: 0, graduation: 2027, earlyCareer: true, instant: true, daily: false,
  zone: "Asia/Kolkata", time: "08:00", email: false,
};
const at = (time: string, day = 21) => `2026-12-${day}T${time}:00.000Z`;

function job(externalId: string, fields: Partial<Listing> = {}): Listing {
  return {
    externalId, title: "Software Engineer Intern", location: "Pune", type: "Internship", mode: null,
    publishedAt: null, url: "https://jobs.example/" + externalId, description: "Python. Class of 2027.",
    ...fields,
  };
}

function setup(t: TestContext) {
  const db = openDatabase(":memory:");
  t.after(async () => (await db.close()));
  const sync = async (jobs: Listing[], time: string) => {
    (await recordSync(db, employer, { jobs }, time));
    (await collect(db, time));
  };
  return { db, sync };
}

test("preview explains current matches, validates settings and never backfills on subscription", async t => {
  const { db, sync } = (await setup(t));
  (await sync([job("old"), job("wrong", { description: "Python. Class of 2025." })], at("01:00")));
  await assert.rejects(async () => (await saveSubscription(db, "a", { ...settings, skills: [], roles: [] })));
  await assert.rejects(async () => (await saveSubscription(db, "a", { ...settings, zone: "Invalid/Zone" })));
  assert.equal((await subscription(db, "a")), null);
  const result = (await preview(db, settings));
  assert.equal(result.count, 1);
  assert.match(result.jobs[0].reasons.join(" "), /Python/);
  (await saveSubscription(db, "a", settings, true, at("01:10")));
  (await sync([job("old"), job("late", { publishedAt: at("01:05") })], at("01:20")));
  assert.equal((await unread(db, "a")), 0);
  assert.deepEqual((await subscription(db, "a"))?.settings, settings);
});

test("a saved alert filters all pages of Explore and never personalizes another guest", async t => {
  const { db, sync } = (await setup(t));
  const jobs = Array.from({ length: 22 }, (_, id) => job(String(id)));
  (await sync([...jobs, job("unrelated", { title: "Product Designer" })], at("00:30")));
  (await saveSubscription(db, "a", settings, true, at("01:00")));
  assert.equal((await preview(db, settings)).jobs.length, 20);
  const params = new URLSearchParams("matches=1&page=2");
  assert.equal((await catalog(db, "a", params)).jobs.length, 2);
  assert.equal((await catalog(db, "b", params)).total, 0);
  params.set("location", "Mumbai");
  assert.equal((await catalog(db, "a", params)).total, 0);
});

test("one instant alert survives worker retries, edits, failure, closure and reopening", async t => {
  const { db, sync } = (await setup(t));
  (await saveSubscription(db, "a", settings, true, at("01:00")));
  const eligible = job("new", { publishedAt: at("01:02") });
  (await sync([eligible, job("senior", { description: "Python. Minimum 5 years of experience." })], at("01:05")));
  const [alert] = (await inbox(db, "a"));
  assert.equal(alert.kind, "instant");
  assert.equal(alert.jobs[0].url, eligible.url);
  (await collect(db, at("01:06")));
  (await sync([eligible], at("01:10")));
  (await sync([{ ...eligible, title: "Software Engineering Intern" }], at("01:15")));
  (await recordSync(db, employer, { error: "Timeout" }, at("01:20")));
  (await collect(db, at("01:20")));
  assert.equal((await preview(db, settings)).count, 0);
  (await sync([], at("01:30")));
  assert.equal((await inbox(db, "a"))[0].jobs[0].active, 0);
  (await sync([eligible], at("01:40")));
  assert.deepEqual((await inbox(db, "a")).map(b => b.id), [alert.id]);
});

test("08:00 IST digest batches once per day and rechecks eligibility and closures", async t => {
  const { db, sync } = (await setup(t));
  (await saveSubscription(db, "a", { ...settings, daily: true, instant: false }, true, at("01:00")));
  (await sync([job("a"), job("b"), job("closed"), job("edited")], at("02:15")));
  const active = [job("a"), job("b"), job("edited", { description: "Java only" })];
  (await sync(active, at("02:29")));
  assert.equal((await unread(db, "a")), 0);
  (await collect(db, at("02:30")));
  const [digest] = (await inbox(db, "a"));
  assert.equal(digest.kind, "daily");
  assert.deepEqual(digest.jobs.map(j => j.url).sort(), [job("a").url, job("b").url]);
  (await sync([...active, job("tomorrow")], at("02:31")));
  (await collect(db, at("02:29", 22)));
  assert.equal((await unread(db, "a")), 1);
  (await collect(db, at("02:30", 22)));
  assert.deepEqual((await inbox(db, "a"))[0].jobs.map(j => j.url), [job("tomorrow").url]);
  (await collect(db, at("02:30", 23)));
  assert.equal((await unread(db, "a")), 2);
});

test("an outage defers only that board's pending matches until a healthy digest", async t => {
  const { db, sync } = (await setup(t));
  (await saveSubscription(db, "a", { ...settings, daily: true, instant: false }, true, at("01:00")));
  const other = { ...employer, id: "other", board: "other", company: "Other" };
  (await recordSync(db, other, { jobs: [job("healthy")] }, at("02:10")));
  (await sync([job("delayed"), job("closed")], at("02:11")));
  (await recordSync(db, employer, { error: "Timeout" }, at("02:29")));
  (await collect(db, at("02:30")));
  assert.deepEqual((await inbox(db, "a"))[0].jobs.map(j => j.url), [job("healthy").url]);
  (await sync([job("delayed")], at("03:00")));
  (await collect(db, at("02:30", 22)));
  assert.deepEqual((await inbox(db, "a"))[0].jobs.map(j => j.url), [job("delayed").url]);
  (await collect(db, at("02:30", 23)));
  assert.equal((await unread(db, "a")), 2);
});

test("pausing clears unsent matches and resuming skips missed discoveries", async t => {
  const { db, sync } = (await setup(t));
  const both = { ...settings, daily: true };
  (await saveSubscription(db, "a", both, true, at("01:00")));
  (await sync([job("before")], at("01:05")));
  (await saveSubscription(db, "a", both, false, at("01:10")));
  (await sync([job("before"), job("during")], at("01:20")));
  (await saveSubscription(db, "a", both, true, at("01:30")));
  (await sync([job("before"), job("during"), job("after")], at("02:30")));
  assert.deepEqual((await inbox(db, "a")).map(b => [b.kind, b.jobs.map(j => j.url)]), [
    ["daily", [job("after").url]], ["instant", [job("after").url]], ["instant", [job("before").url]],
  ]);
});

test("two guests cannot read or erase one another's matches", async t => {
  const { db, sync } = (await setup(t));
  for (const owner of ["a", "b"]) (await saveSubscription(db, owner, settings, true, at("01:00")));
  (await sync([job("new")], at("01:05")));
  const [a] = (await inbox(db, "a"));
  assert.deepEqual((await batchJobs(db, "b", a.id)), []);
  (await change(db, "a", { action: "clear" }));
  assert.equal((await subscription(db, "a")), null);
  assert.equal((await unread(db, "a")), 0);
  assert.deepEqual((await batchJobs(db, "a", a.id)), []);
  assert.equal((await inbox(db, "b"))[0].jobs[0].url, job("new").url);
});

test("rescheduling a digest keeps previous matches and the original observation window", async t => {
  const { db, sync } = (await setup(t));
  const morning = { ...settings, daily: true, instant: false };
  (await saveSubscription(db, "a", morning, true, at("00:10")));
  (await sync([job("overnight")], at("01:30")));
  (await saveSubscription(db, "a", { ...morning, time: "09:00" }, true, at("02:00")));
  (await collect(db, at("02:30")));
  assert.equal((await unread(db, "a")), 0);
  (await collect(db, at("03:30")));
  assert.equal((await inbox(db, "a"))[0].jobs[0].url, job("overnight").url);
  assert.equal((await subscription(db, "a"))?.since, at("00:10"));
});
