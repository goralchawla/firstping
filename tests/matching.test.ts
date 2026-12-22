import assert from "node:assert/strict";
import test from "node:test";
import { extractProfile, matchJob, type Criteria } from "../lib/matching.ts";

const profile: Criteria = {
  roles: ["Software Engineer"], skills: [], location: "", mode: "", type: "",
  experience: 0, graduation: 2027, earlyCareer: true,
};
const job = {
  title: "SDE I", description: "Build APIs with Python and JavaScript.",
  location: "Bengaluru, Pune", type: "Full-time", mode: "Hybrid",
};

test("role alternatives include common title variants, without substring matches", () => {
  for (const title of ["SDE-1", "SWE", "Software Development Engineer", "Front-end Developer", "Back End Engineer"]) {
    assert.ok(matchJob(profile, { ...job, title }).matches, title);
  }
  const roles = ["Data Analyst", "Backend Developer"];
  const title = "[Backend, Onsite] Software Engineering Intern";
  assert.ok(matchJob({ ...profile, roles }, { ...job, title }).matches);
  assert.ok(matchJob({ ...profile, roles: ["Software Development Engineer"] }, job).matches);
  assert.ok(matchJob({ ...profile, roles: ["SWE Internship"] }, { ...job, title: "Software Engineer, Winter Intern" }).matches);
  assert.ok(!matchJob({ ...profile, roles }, { ...job, title: "Frontend Developer" }).matches);
  assert.ok(!matchJob(profile, { ...job, title: "SDET", description: "Partner with software engineers" }).matches);
});

test("roles and skills both matter, and explanations only name shared skills", () => {
  const criteria = { ...profile, skills: ["Java", "Python", "React"] };
  const result = matchJob(criteria, job);
  assert.ok(result.matches);
  assert.match(result.reasons.join(" "), /Python/);
  assert.doesNotMatch(result.reasons.join(" "), /Java|React/);
  assert.ok(!matchJob(criteria, { ...job, title: "Recruiter" }).matches);
  assert.ok(!matchJob(criteria, { ...job, description: "Use JavaScript and reactive streams" }).matches);
  assert.ok(!matchJob({ ...profile, skills: ["C", "C#"] }, { ...job, description: "C++" }).matches);
  assert.ok(matchJob({ ...profile, skills: ["Node.js"] }, { ...job, description: "NodeJS" }).matches);
});

test("explicit preferences require matching metadata and exact cities", () => {
  const criteria = { ...profile, location: "Pune", type: "Full-time", mode: "Hybrid" };
  assert.ok(matchJob(criteria, job).matches);
  for (const mismatch of [{ location: "Pun" }, { location: "India" }, { mode: null }, { type: null },
    { type: "Internship" }, { mode: "Remote" }]) {
    const result = matchJob(criteria, { ...job, ...mismatch });
    assert.ok(!result.matches && result.warnings.length > 0);
  }
});

test("clearly senior titles and firm experience floors exclude early-career matches", () => {
  for (const title of ["Senior Software Engineer", "Sr. SDE", "SDE III", "Staff Software Engineer"]) {
    assert.ok(!matchJob(profile, { ...job, title }).matches);
    assert.ok(matchJob({ ...profile, earlyCareer: false }, { ...job, title }).matches);
  }
  for (const description of ["3+ years", "3+ years of experience", "Minimum 3 years", "3–5 years in software development",
    "Experience: 3 to 5 years", "3 years of relevant industry experience"]) {
    const posting = { ...job, description };
    assert.ok(!matchJob(profile, posting).matches, description);
    assert.ok(!matchJob({ ...profile, experience: null }, posting).matches, description);
    assert.ok(matchJob({ ...profile, experience: 3, earlyCareer: false }, posting).matches, description);
  }
  const description = "0-1 years in development.\n## Preferred qualifications\n3+ years of experience";
  assert.ok(matchJob(profile, { ...job, description }).matches);
});

test("graduation checks use named cohorts, not dates or unknown criteria", () => {
  for (const description of ["Class of 2027", "2026 or 2027 graduates", "Graduating in 2027/28", "Batch of 2026–2028"]) {
    assert.ok(matchJob(profile, { ...job, description }).matches, description);
    assert.ok(!matchJob({ ...profile, graduation: 2025 }, { ...job, description }).matches, description);
  }
  const unknown = matchJob(profile, { ...job, description: "Join by May 2026." });
  assert.ok(unknown.matches);
  assert.match(unknown.warnings.join(" "), /experience/i);
  assert.match(unknown.warnings.join(" "), /graduation/i);
  assert.doesNotMatch(unknown.reasons.join(" "), /eligib|graduation|experience/i);
});

test("CV suggestions preserve skill boundaries and only use explicit graduation years", () => {
  assert.deepEqual(extractProfile("SDE intern\nExpected graduation: May 2027\nC++, React.js, TypeScript and NodeJS"), {
    roles: ["Software Engineer"], skills: ["TypeScript", "C++", "React", "Node.js"], graduation: 2027,
  });
  assert.deepEqual(extractProfile("Summer project 2025. Built JavaScript apps."), {
    roles: [], skills: ["JavaScript"], graduation: null,
  });
  assert.deepEqual(extractProfile("Front-End Engineer, Batch of 2027").roles, ["Frontend Developer"]);
  assert.equal(extractProfile("Class of 2026 or later").graduation, null);
  assert.equal(extractProfile("2026 or 2027 graduates").graduation, null);
});
