import assert from "node:assert/strict";
import test from "node:test";
import { fetchJobs, type Source } from "../lib/feeds.ts";

const greenhouse: Source = { provider: "greenhouse", board: "acme", hosts: ["careers.example"] };
const lever: Source = { provider: "lever", board: "acme", hosts: ["jobs.lever.co"] };
const posting = {
  id: 42,
  title: " Software Engineering Intern ",
  location: { name: "Hybrid in Bangalore; Gurugram; Gurgaon, India" },
  first_published: "2026-10-01T05:30:00+05:30",
  updated_at: "2026-11-03T10:12:00Z",
  absolute_url: "https://careers.example/jobs/42",
  content: "&lt;h3&gt;About&lt;/h3&gt;&lt;p&gt;Build R&amp;amp;D tools&lt;/p&gt;" +
    "&lt;script&gt;doNotInclude()&lt;/script&gt;&lt;ul&gt;&lt;li&gt;Python&lt;/li&gt;&lt;/ul&gt;",
};

test("Greenhouse normalizes India roles, preserves publication and omits expired posts", async t => {
  const jobs = [
    posting,
    { ...posting, id: 46, internal_job_id: null },
    { ...posting, id: 43, location: { name: "Indianapolis, IN" } },
    { ...posting, id: 44, application_deadline: "2000-01-01T00:00:00Z" },
    { ...posting, id: 45, title: "Internal Auditor", location: { name: "India" }, first_published: null },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json({ jobs, meta: { total: jobs.length } }));
  const results = await fetchJobs(greenhouse);
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], {
    externalId: "42",
    title: "Software Engineering Intern",
    location: "Bengaluru, Gurugram",
    type: "Internship",
    mode: "Hybrid",
    publishedAt: "2026-10-01T00:00:00.000Z",
    url: posting.absolute_url,
    description: "## About\nBuild R&D tools\n• Python",
  });
  assert.equal(results[1].publishedAt, null);
  assert.equal(results[1].type, null);
  assert.equal(results[1].mode, null);
});

test("Lever keeps untitled lists and distinguishes full-time internships and creation dates", async t => {
  const job = {
    id: "abc", text: "Software Engineer, Intern", createdAt: 1757916149833,
    categories: { location: "Pune, Maharashtra", allLocations: ["Pune", "Bangalore"], commitment: "Full Time" },
    workplaceType: "onsite", applyUrl: "https://jobs.lever.co/acme/abc/apply",
    description: "<div>Join us.</div>",
    lists: [{ text: "Skills", content: "<li>Java</li>" }, { text: "", content: "<li>SQL</li>" }],
    additional: "<p>Apply today.</p>",
  };
  t.mock.method(globalThis, "fetch", async () => Response.json([
    job,
    { ...job, id: "interest", text: "Future Opportunities @ Acme" },
    { ...job, id: "xyz", text: "Developer", categories: { location: "Remote", commitment: "Full Time Employee" },
      country: "IN", workplaceType: "remote" },
    { ...job, id: "uk", categories: { location: "London" }, country: "GB" },
  ]));
  const results = await fetchJobs(lever);
  assert.equal(results.length, 2);
  assert.deepEqual(results[0], {
    externalId: "abc", title: job.text, location: "Pune, Bengaluru", type: "Internship", mode: "On-site",
    publishedAt: null, url: job.applyUrl, description: "Join us.\n## Skills\n• Java\n• SQL\nApply today.",
  });
  assert.equal(results[1].location, "India");
  assert.equal(results[1].mode, "Remote");
  assert.equal(results[1].type, "Full-time");
});

test("hard-wrapped Word lists keep whole bullets and section headings", async t => {
  const content = "<p><strong>Skills:</strong><br>\uf0b7 Use data-<br>driven tools and<br>APIs.<br>\uf0b7 SQL</p>";
  t.mock.method(globalThis, "fetch", async () => Response.json({
    jobs: [{ ...posting, content }], meta: { total: 1 },
  }));
  const [job] = await fetchJobs(greenhouse);
  assert.equal(job.description, "## Skills:\n• Use data-driven tools and APIs.\n• SQL");
});

test("failed or malformed snapshots cannot be mistaken for empty boards", async t => {
  const replies = [
    new Response(null, { status: 429 }),
    Response.json([], { status: 206 }),
    Response.json({ error: "unavailable" }),
    Response.json({ jobs: [], meta: { total: 4 } }),
    Response.json({ jobs: [posting, {}], meta: { total: 2 } }),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  await assert.rejects(fetchJobs(lever), /429/);
  await assert.rejects(fetchJobs(lever), /206/);
  await assert.rejects(fetchJobs(lever), /Invalid Lever board/);
  await assert.rejects(fetchJobs(greenhouse), /Incomplete Greenhouse board/);
  await assert.rejects(fetchJobs(greenhouse), /Invalid Greenhouse ID/);
});

test("application links must use HTTPS and an exact employer-approved host", async t => {
  const urls = ["http://careers.example", "https://careers.example.invalid", "https://user@careers.example"];
  t.mock.method(globalThis, "fetch", async () => Response.json({
    jobs: [{ ...posting, absolute_url: urls.shift() }], meta: { total: 1 },
  }));
  while (urls.length) await assert.rejects(fetchJobs(greenhouse), /Untrusted/);
});
