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

function setup(t: TestContext) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  recordSync(db, employer, { jobs: [job] }, first);
  const read = (query = "", owner = "a") => catalog(db, owner, new URLSearchParams(query));
  return { db, read, id: read().details!.id };
}

test("replays and edits keep the original discovery time and identity", t => {
  const { db, read, id } = setup(t);
  const edited = { ...job, title: "Backend Intern" };
  recordSync(db, employer, { jobs: [job, edited] }, second);
  const feed = read();
  assert.equal(feed.total, 1);
  assert.equal(feed.details?.id, id);
  assert.equal(feed.details?.title, edited.title);
  assert.equal(feed.details?.firstSeen, first);
  assert.equal(feed.details?.lastSeen, second);
  assert.equal(feed.details?.publishedAt, null);
});

test("feed failures preserve listings and a failed write rolls back the entire snapshot", t => {
  const { db, read, id } = setup(t);
  recordSync(db, employer, { error: "Timeout" }, second);
  assert.equal(read().details?.lastSeen, first);
  assert.equal(read().companies[0].lastSuccess, first);
  assert.equal(read().companies[0].error, "Timeout");
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'write failed'); END");
  assert.throws(() => recordSync(db, employer, { jobs: [job] }, second), /write failed/);
  assert.equal(read().details?.id, id);
  assert.equal(read().companies[0].error, "Timeout");
});

test("closing and reopening affect only the synced board and keep private activity", t => {
  const { db, read, id } = setup(t);
  recordSync(db, { ...employer, id: "other", company: "Other", board: "other" }, { jobs: [job] });
  change(db, "a", { action: "save", id, enabled: true });
  change(db, "a", { action: "track", id, stage: "Applied" });
  change(db, "a", { action: "follow", id: employer.id, enabled: true });
  assert.deepEqual(read("view=watchlist").jobs.map(j => j.id), [id]);
  recordSync(db, employer, { jobs: [] }, second);
  assert.deepEqual(read().jobs.map(j => j.company), ["Other"]);
  assert.equal(read("view=watchlist").total, 0);
  assert.equal(read("view=saved").details?.active, 0);
  assert.equal(read("view=applications").details?.active, 0);
  recordSync(db, employer, { jobs: [job] });
  const reopened = read("view=watchlist").details!;
  assert.equal(reopened.id, id);
  assert.equal(reopened.firstSeen, first);
  assert.equal(reopened.saved, 1);
  assert.equal(reopened.stage, "Applied");
});

test("guest activity stays isolated and application stages are independent of bookmarks", t => {
  const { db, read, id } = setup(t);
  change(db, "a", { action: "follow", id: employer.id, enabled: true });
  change(db, "a", { action: "save", id, enabled: true });
  assert.equal(read("view=applications").total, 0);
  change(db, "a", { action: "track", id, stage: "Applied" });
  change(db, "a", { action: "track", id, stage: "Interview" });
  assert.equal(read("view=applications&stage=Applied").total, 0);
  assert.equal(read("view=applications&stage=Interview").total, 1);
  for (const view of ["saved", "applications", "watchlist"]) {
    assert.equal(read(`view=${view}&job=${id}`, "b").details, undefined);
  }
  change(db, "b", { action: "track", id, stage: "Offer" });
  change(db, "a", { action: "save", id, enabled: false });
  assert.equal(read().details?.stage, "Interview");
  assert.equal(read("view=saved").total, 0);
  change(db, "a", { action: "clear" });
  assert.equal(read().details?.stage, null);
  assert.equal(read().companies[0].following, 0);
  assert.equal(read("", "b").details?.stage, "Offer");
});

test("search and location filters compose, preserve pagination and exclude unknown post dates", t => {
  const { db, read } = setup(t);
  const jobs = Array.from({ length: pageSize + 1 }, (_, i) => ({ ...job, externalId: String(i) }));
  recordSync(db, employer, { jobs: [...jobs, { ...job, externalId: "extra", location: "Mumbai" }] });
  const filters = "q=python&location=Pune&type=Internship&mode=Hybrid&company=Acme";
  const head = read(filters);
  const tail = read(filters + "&page=2");
  assert.equal(head.total, pageSize + 1);
  assert.equal(head.pages, 2);
  assert.equal(tail.jobs.length, 1);
  const deepLink = read(filters + "&job=" + tail.jobs[0].id);
  assert.equal(deepLink.page, 2);
  assert.equal(deepLink.details?.id, tail.jobs[0].id);
  assert.equal(read(filters + "&page=2&job=" + head.jobs[0].id).page, 1);
  assert.ok(!head.jobs.some(j => j.id === tail.jobs[0].id));
  assert.equal(read(filters + "&days=7").total, 0);
  assert.equal(read("q=unrelated").details, undefined);
  assert.equal(read("location=Pun").total, 0);
});

test("old job links never switch the application target, and unlisted fields can be inspected", t => {
  const { db, read, id } = setup(t);
  recordSync(db, employer, { jobs: [{ ...job, externalId: "new", mode: null, type: null }] });
  assert.equal(read("job=" + id).details, undefined);
  assert.equal(read("mode=unknown&type=unknown").total, 1);
  assert.equal(read("mode=Remote").total, 0);
});

test("the student feed puts engineering internships first without treating managers as graduates", t => {
  const { db, read } = setup(t);
  recordSync(db, employer, { jobs: [
    { ...job, externalId: "1", title: "Associate Manager", type: "Full-time" },
    { ...job, externalId: "2", title: "Junior Developer", type: "Full-time" },
    { ...job, externalId: "3", title: "Sales Intern" },
    job,
  ] });
  assert.deepEqual(read().jobs.map(row => row.title),
    ["Engineering Intern", "Sales Intern", "Junior Developer", "Associate Manager"]);
});
