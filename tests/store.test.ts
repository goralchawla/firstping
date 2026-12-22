import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { catalog, change, pageSize } from "../lib/catalog.ts";
import type { Listing } from "../lib/feeds.ts";
import { openDatabase, recordSync, type Employer } from "../lib/store.ts";

const employer: Employer = {
  id: "acme", company: "Acme", board: "acme", provider: "greenhouse", hosts: ["jobs.example"],
};
const job: Listing = {
  externalId: "42", title: "Engineering Intern", description: "Build APIs with Python",
  location: "Bengaluru, Pune", mode: "Hybrid", type: "Internship",
  publishedAt: null, url: "https://jobs.example/42",
};
const first = "2026-12-01T00:00:00.000Z";
const second = "2026-12-02T00:00:00.000Z";

async function setup(t: TestContext) {
  const db = openDatabase(":memory:");
  t.after(async () => (await db.close()));
  (await recordSync(db, employer, { jobs: [job] }, first));
  const read = async (query = "", owner = "a") => (await catalog(db, owner, new URLSearchParams(query)));
  return { db, read, id: (await read()).details!.id };
}

test("replays and edits keep the original discovery time and identity", async t => {
  const { db, read, id } = (await setup(t));
  const edited = { ...job, title: "Backend Intern" };
  (await recordSync(db, employer, { jobs: [job, edited] }, second));
  const feed = (await read());
  assert.equal(feed.total, 1);
  assert.equal(feed.details?.id, id);
  assert.equal(feed.details?.title, edited.title);
  assert.equal(feed.details?.firstSeen, first);
  assert.equal(feed.details?.lastSeen, second);
  assert.equal(feed.details?.publishedAt, null);
});

test("feed failures preserve listings and a failed write rolls back the entire snapshot", async t => {
  const { db, read, id } = (await setup(t));
  (await recordSync(db, employer, { error: "Timeout" }, second));
  assert.equal((await read()).details?.lastSeen, first);
  assert.equal((await read()).companies[0].lastSuccess, first);
  assert.equal((await read()).companies[0].error, "Timeout");
  (await db.exec("CREATE TRIGGER fail BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'write failed'); END"));
  await assert.rejects(async () => (await recordSync(db, employer, { jobs: [job] }, second)), /write failed/);
  assert.equal((await read()).details?.id, id);
  assert.equal((await read()).companies[0].error, "Timeout");
});

test("closing and reopening affect only the synced board and keep private activity", async t => {
  const { db, read, id } = (await setup(t));
  (await recordSync(db, { ...employer, id: "other", company: "Other", board: "other" }, { jobs: [job] }));
  (await change(db, "a", { action: "save", id, enabled: true }));
  (await change(db, "a", { action: "track", id, stage: "Applied" }));
  (await change(db, "a", { action: "follow", id: employer.id, enabled: true }));
  assert.deepEqual((await read("view=watchlist")).jobs.map(j => j.id), [id]);
  (await recordSync(db, employer, { jobs: [] }, second));
  assert.deepEqual((await read()).jobs.map(j => j.company), ["Other"]);
  assert.equal((await read("view=watchlist")).total, 0);
  assert.equal((await read("view=saved")).details?.active, 0);
  assert.equal((await read("view=applications")).details?.active, 0);
  (await recordSync(db, employer, { jobs: [job] }));
  const reopened = (await read("view=watchlist")).details!;
  assert.equal(reopened.id, id);
  assert.equal(reopened.firstSeen, first);
  assert.equal(reopened.saved, 1);
  assert.equal(reopened.stage, "Applied");
});

test("guest activity stays isolated and application stages are independent of bookmarks", async t => {
  const { db, read, id } = (await setup(t));
  (await change(db, "a", { action: "follow", id: employer.id, enabled: true }));
  (await change(db, "a", { action: "save", id, enabled: true }));
  assert.equal((await read("view=applications")).total, 0);
  (await change(db, "a", { action: "track", id, stage: "Applied" }));
  (await change(db, "a", { action: "track", id, stage: "Interview" }));
  assert.equal((await read("view=applications&stage=Applied")).total, 0);
  assert.equal((await read("view=applications&stage=Interview")).total, 1);
  for (const view of ["saved", "applications", "watchlist"]) {
    assert.equal((await read(`view=${view}&job=${id}`, "b")).details, undefined);
  }
  (await change(db, "b", { action: "track", id, stage: "Offer" }));
  (await change(db, "a", { action: "save", id, enabled: false }));
  assert.equal((await read()).details?.stage, "Interview");
  assert.equal((await read("view=saved")).total, 0);
  (await change(db, "a", { action: "clear" }));
  assert.equal((await read()).details?.stage, null);
  assert.equal((await read()).companies[0].following, 0);
  assert.equal((await read("", "b")).details?.stage, "Offer");
});

test("search and location filters compose, preserve pagination and exclude unknown post dates", async t => {
  const { db, read } = (await setup(t));
  const jobs = Array.from({ length: pageSize + 1 }, (_, i) => ({ ...job, externalId: String(i) }));
  (await recordSync(db, employer, { jobs: [...jobs, { ...job, externalId: "extra", location: "Mumbai" }] }));
  const filters = "q=python&location=Pune&type=Internship&mode=Hybrid&company=Acme";
  const head = (await read(filters));
  const tail = (await read(filters + "&page=2"));
  assert.equal(head.total, pageSize + 1);
  assert.equal(head.pages, 2);
  assert.equal(tail.jobs.length, 1);
  const deepLink = (await read(filters + "&job=" + tail.jobs[0].id));
  assert.equal(deepLink.page, 2);
  assert.equal(deepLink.details?.id, tail.jobs[0].id);
  assert.equal((await read(filters + "&page=2&job=" + head.jobs[0].id)).page, 1);
  assert.ok(!head.jobs.some(j => j.id === tail.jobs[0].id));
  assert.equal((await read(filters + "&days=7")).total, 0);
  assert.equal((await read("q=unrelated")).details, undefined);
  assert.equal((await read("location=Pun")).total, 0);
});

test("old job links never switch the application target, and unlisted fields can be inspected", async t => {
  const { db, read, id } = (await setup(t));
  (await recordSync(db, employer, { jobs: [{ ...job, externalId: "new", mode: null, type: null }] }));
  assert.equal((await read("job=" + id)).details, undefined);
  assert.equal((await read("mode=unknown&type=unknown")).total, 1);
  assert.equal((await read("mode=Remote")).total, 0);
});

test("the student feed puts engineering internships first without treating managers as graduates", async t => {
  const { db, read } = (await setup(t));
  (await recordSync(db, employer, { jobs: [
    { ...job, externalId: "1", title: "Associate Manager", type: "Full-time" },
    { ...job, externalId: "2", title: "Junior Developer", type: "Full-time" },
    { ...job, externalId: "3", title: "Sales Intern" },
    job,
  ] }));
  assert.deepEqual((await read()).jobs.map(row => row.title),
    ["Engineering Intern", "Sales Intern", "Junior Developer", "Associate Manager"]);
});
