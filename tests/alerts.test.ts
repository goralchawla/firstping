import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { batchJobs, collect, inbox, preview, savePersonalProfile, personalProfile, unread, type Settings } from "../lib/alerts.ts";
import { catalog } from "../lib/catalog.ts";
import type { Listing } from "../lib/feeds.ts";
import { openDatabase, recordSync, type Employer } from "../lib/store.ts";

const employer: Employer = { id: "acme", company: "Acme", board: "acme", provider: "greenhouse", hosts: ["jobs.example"] };
const settings: Settings = {
  roles: ["Software Engineer"], skills: ["Python"], location: "Pune", type: "Internship", mode: "",
  experience: 0, graduation: 2027, earlyCareer: true, instant: false, daily: true,
  zone: "Asia/Kolkata", time: "08:00", email: false,
};
const at = (time: string, day = 21) => `2026-12-${day}T${time}:00.000Z`;
function job(externalId: string, fields: Partial<Listing> = {}): Listing {
  return { externalId, title: "Software Engineer Intern", location: "Pune", type: "Internship", mode: null,
    publishedAt: null, url: "https://jobs.example/" + externalId, description: "Python. Class of 2027.", ...fields };
}
function setup(t: TestContext) {
  const db = openDatabase(":memory:");
  t.after(async () => (await db.close()));
  const sync = async (jobs: Listing[], time: string) => {
    await recordSync(db, employer, { jobs }, time);
    await collect(db, time);
  };
  return { db, sync };
}

test("preview validates a single daily profile and saving never backfills old postings", async t => {
  const { db, sync } = setup(t);
  await sync([job("old"), job("wrong", { description: "Python. Class of 2025." })], at("01:00"));
  await assert.rejects(async () => savePersonalProfile(db, "owner", { ...settings, roles: [], skills: [] }));
  await assert.rejects(async () => savePersonalProfile(db, "owner", { ...settings, zone: "Invalid/Zone" }));
  await assert.rejects(async () => savePersonalProfile(db, "owner", { ...settings, instant: true }));
  assert.equal(await personalProfile(db, "owner"), null);
  const result = await preview(db, settings);
  assert.equal(result.count, 1);
  assert.match(result.jobs[0].reasons.join(" "), /Python/);
  await savePersonalProfile(db, "owner", settings, true, at("01:10"));
  await sync([job("old"), job("late", { publishedAt: at("01:05") })], at("02:30"));
  assert.equal(await unread(db, "owner"), 0);
  assert.deepEqual((await personalProfile(db, "owner"))?.settings, settings);
});

test("criteria filter Explore results when explicitly supplied by the private profile", async t => {
  const { db, sync } = setup(t);
  const jobs = Array.from({ length: 22 }, (_, id) => job(String(id)));
  await sync([...jobs, job("unrelated", { title: "Product Designer" })], at("00:30"));
  await savePersonalProfile(db, "owner", settings, true, at("01:00"));
  assert.equal((await preview(db, settings)).jobs.length, 20);
  const params = new URLSearchParams("matches=1&page=2");
  assert.equal((await catalog(db, "owner", params, settings)).jobs.length, 2);
  assert.equal((await catalog(db, "visitor", params)).total, 0);
  params.set("location", "Mumbai");
  assert.equal((await catalog(db, "owner", params, settings)).total, 0);
});

test("the morning digest batches once per day and rechecks eligibility and closures", async t => {
  const { db, sync } = setup(t);
  await savePersonalProfile(db, "owner", settings, true, at("01:00"));
  await sync([job("a"), job("b"), job("closed"), job("edited")], at("02:15"));
  const active = [job("a"), job("b"), job("edited", { description: "Java only" })];
  await sync(active, at("02:29"));
  assert.equal(await unread(db, "owner"), 0);
  await collect(db, at("02:30"));
  const [digest] = await inbox(db, "owner");
  assert.equal(digest.kind, "daily");
  assert.deepEqual(digest.jobs.map(j => j.url).sort(), [job("a").url, job("b").url]);
  await sync([...active, job("tomorrow")], at("02:31"));
  await collect(db, at("02:29", 22));
  assert.equal(await unread(db, "owner"), 1);
  await collect(db, at("02:30", 22));
  assert.deepEqual((await inbox(db, "owner"))[0].jobs.map(j => j.url), [job("tomorrow").url]);
  await collect(db, at("02:30", 23));
  assert.equal(await unread(db, "owner"), 2);
});

test("an outage defers a board's pending matches until a healthy digest", async t => {
  const { db, sync } = setup(t);
  await savePersonalProfile(db, "owner", settings, true, at("01:00"));
  const other = { ...employer, id: "other", board: "other", company: "Other" };
  await recordSync(db, other, { jobs: [job("healthy")] }, at("02:10"));
  await sync([job("delayed"), job("closed")], at("02:11"));
  await recordSync(db, employer, { error: "Timeout" }, at("02:29"));
  await collect(db, at("02:30"));
  assert.deepEqual((await inbox(db, "owner"))[0].jobs.map(j => j.url), [job("healthy").url]);
  await sync([job("delayed")], at("03:00"));
  await collect(db, at("02:30", 22));
  assert.deepEqual((await inbox(db, "owner"))[0].jobs.map(j => j.url), [job("delayed").url]);
  await collect(db, at("02:30", 23));
  assert.equal(await unread(db, "owner"), 2);
});

test("changing the digest time preserves matches found overnight", async t => {
  const { db, sync } = setup(t);
  await savePersonalProfile(db, "owner", settings, true, at("00:10"));
  await sync([job("overnight")], at("01:30"));
  await savePersonalProfile(db, "owner", { ...settings, time: "09:00" }, true, at("02:00"));
  await collect(db, at("02:30"));
  assert.equal(await unread(db, "owner"), 0);
  await collect(db, at("03:30"));
  assert.equal((await inbox(db, "owner"))[0].jobs[0].url, job("overnight").url);
  assert.equal((await personalProfile(db, "owner"))?.since, at("00:10"));
});

test("unrelated owners cannot read another profile's email batches", async t => {
  const { db, sync } = setup(t);
  await savePersonalProfile(db, "owner-a", settings, true, at("01:00"));
  await sync([job("new")], at("02:30"));
  const [batch] = await inbox(db, "owner-a");
  assert.deepEqual(await batchJobs(db, "owner-b", batch.id), []);
});
