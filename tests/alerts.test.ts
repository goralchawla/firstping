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
  t.after(() => db.close());
  const sync = (jobs: Listing[], time: string) => {
    recordSync(db, employer, { jobs }, time);
    collect(db, time);
  };
  return { db, sync };
}

test("preview explains current matches, validates settings and never backfills on subscription", t => {
  const { db, sync } = setup(t);
  sync([job("old"), job("wrong", { description: "Python. Class of 2025." })], at("01:00"));
  assert.throws(() => saveSubscription(db, "a", { ...settings, skills: [], roles: [] }));
  assert.throws(() => saveSubscription(db, "a", { ...settings, zone: "Invalid/Zone" }));
  assert.equal(subscription(db, "a"), null);
  const result = preview(db, settings);
  assert.equal(result.count, 1);
  assert.match(result.jobs[0].reasons.join(" "), /Python/);
  saveSubscription(db, "a", settings, true, at("01:10"));
  sync([job("old"), job("late", { publishedAt: at("01:05") })], at("01:20"));
  assert.equal(unread(db, "a"), 0);
  assert.deepEqual(subscription(db, "a")?.settings, settings);
});

test("a saved alert filters all pages of Explore and never personalizes another guest", t => {
  const { db, sync } = setup(t);
  const jobs = Array.from({ length: 22 }, (_, id) => job(String(id)));
  sync([...jobs, job("unrelated", { title: "Product Designer" })], at("00:30"));
  saveSubscription(db, "a", settings, true, at("01:00"));
  assert.equal(preview(db, settings).jobs.length, 20);
  const params = new URLSearchParams("matches=1&page=2");
  assert.equal(catalog(db, "a", params).jobs.length, 2);
  assert.equal(catalog(db, "b", params).total, 0);
  params.set("location", "Mumbai");
  assert.equal(catalog(db, "a", params).total, 0);
});

test("one instant alert survives worker retries, edits, failure, closure and reopening", t => {
  const { db, sync } = setup(t);
  saveSubscription(db, "a", settings, true, at("01:00"));
  const eligible = job("new", { publishedAt: at("01:02") });
  sync([eligible, job("senior", { description: "Python. Minimum 5 years of experience." })], at("01:05"));
  const [alert] = inbox(db, "a");
  assert.equal(alert.kind, "instant");
  assert.equal(alert.jobs[0].url, eligible.url);
  collect(db, at("01:06"));
  sync([eligible], at("01:10"));
  sync([{ ...eligible, title: "Software Engineering Intern" }], at("01:15"));
  recordSync(db, employer, { error: "Timeout" }, at("01:20"));
  collect(db, at("01:20"));
  assert.equal(preview(db, settings).count, 0);
  sync([], at("01:30"));
  assert.equal(inbox(db, "a")[0].jobs[0].active, 0);
  sync([eligible], at("01:40"));
  assert.deepEqual(inbox(db, "a").map(b => b.id), [alert.id]);
});

test("08:00 IST digest batches once per day and rechecks eligibility and closures", t => {
  const { db, sync } = setup(t);
  saveSubscription(db, "a", { ...settings, daily: true, instant: false }, true, at("01:00"));
  sync([job("a"), job("b"), job("closed"), job("edited")], at("02:15"));
  const active = [job("a"), job("b"), job("edited", { description: "Java only" })];
  sync(active, at("02:29"));
  assert.equal(unread(db, "a"), 0);
  collect(db, at("02:30"));
  const [digest] = inbox(db, "a");
  assert.equal(digest.kind, "daily");
  assert.deepEqual(digest.jobs.map(j => j.url).sort(), [job("a").url, job("b").url]);
  sync([...active, job("tomorrow")], at("02:31"));
  collect(db, at("02:29", 22));
  assert.equal(unread(db, "a"), 1);
  collect(db, at("02:30", 22));
  assert.deepEqual(inbox(db, "a")[0].jobs.map(j => j.url), [job("tomorrow").url]);
  collect(db, at("02:30", 23));
  assert.equal(unread(db, "a"), 2);
});

test("an outage defers only that board's pending matches until a healthy digest", t => {
  const { db, sync } = setup(t);
  saveSubscription(db, "a", { ...settings, daily: true, instant: false }, true, at("01:00"));
  const other = { ...employer, id: "other", board: "other", company: "Other" };
  recordSync(db, other, { jobs: [job("healthy")] }, at("02:10"));
  sync([job("delayed"), job("closed")], at("02:11"));
  recordSync(db, employer, { error: "Timeout" }, at("02:29"));
  collect(db, at("02:30"));
  assert.deepEqual(inbox(db, "a")[0].jobs.map(j => j.url), [job("healthy").url]);
  sync([job("delayed")], at("03:00"));
  collect(db, at("02:30", 22));
  assert.deepEqual(inbox(db, "a")[0].jobs.map(j => j.url), [job("delayed").url]);
  collect(db, at("02:30", 23));
  assert.equal(unread(db, "a"), 2);
});

test("pausing clears unsent matches and resuming skips missed discoveries", t => {
  const { db, sync } = setup(t);
  const both = { ...settings, daily: true };
  saveSubscription(db, "a", both, true, at("01:00"));
  sync([job("before")], at("01:05"));
  saveSubscription(db, "a", both, false, at("01:10"));
  sync([job("before"), job("during")], at("01:20"));
  saveSubscription(db, "a", both, true, at("01:30"));
  sync([job("before"), job("during"), job("after")], at("02:30"));
  assert.deepEqual(inbox(db, "a").map(b => [b.kind, b.jobs.map(j => j.url)]), [
    ["daily", [job("after").url]], ["instant", [job("after").url]], ["instant", [job("before").url]],
  ]);
});

test("two guests cannot read or erase one another's matches", t => {
  const { db, sync } = setup(t);
  for (const owner of ["a", "b"]) saveSubscription(db, owner, settings, true, at("01:00"));
  sync([job("new")], at("01:05"));
  const [a] = inbox(db, "a");
  assert.deepEqual(batchJobs(db, "b", a.id), []);
  change(db, "a", { action: "clear" });
  assert.equal(subscription(db, "a"), null);
  assert.equal(unread(db, "a"), 0);
  assert.deepEqual(batchJobs(db, "a", a.id), []);
  assert.equal(inbox(db, "b")[0].jobs[0].url, job("new").url);
});

test("rescheduling a digest keeps previous matches and the original observation window", t => {
  const { db, sync } = setup(t);
  const morning = { ...settings, daily: true, instant: false };
  saveSubscription(db, "a", morning, true, at("00:10"));
  sync([job("overnight")], at("01:30"));
  saveSubscription(db, "a", { ...morning, time: "09:00" }, true, at("02:00"));
  collect(db, at("02:30"));
  assert.equal(unread(db, "a"), 0);
  collect(db, at("03:30"));
  assert.equal(inbox(db, "a")[0].jobs[0].url, job("overnight").url);
  assert.equal(subscription(db, "a")?.since, at("00:10"));
});
