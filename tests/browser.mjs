import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { collect, inbox, subscription } from "../lib/alerts.ts";
import { openDatabase, recordSync } from "../lib/store.ts";

const origin = "http://127.0.0.1:3189";
async function audit(page) {
  await page.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
  return page.evaluate(async () => {
    const results = await window.axe.run({ runOnly: { type: "tag", values:
      ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return results.violations.map(v => [location.pathname, v.id,
      v.nodes.slice(0, 3).map(n => [n.target.join(" "), n.failureSummary])]);
  });
}
const company = {
  id: "greenland", company: "Example Company", provider: "greenhouse", board: "fixture", hosts: ["jobs.example"],
};
const job = (externalId, title) => ({
  externalId, title, location: "Pune", type: "Internship", mode: "Hybrid", publishedAt: null,
  url: "https://jobs.example/" + externalId, description: "Build APIs using Python.",
});

// Run after npm run build. The production server and simulated collector share only this temporary database.
test("guest job alerts from setup through delivery and pause", { timeout: 60_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "firstping-browser-"));
  const file = join(dir, "test.sqlite");
  const db = openDatabase(file);
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3189"], {
    env: { ...process.env, FIRSTPING_DB: file, RESEND_API_KEY: "", FIRSTPING_FROM: "", FIRSTPING_URL: "", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(server, "exit");
  let browser;
  t.after(async () => {
    await browser?.close();
    server.kill();
    await exited;
    (await db.close());
    rmSync(dir, { recursive: true, force: true });
  });
  await Promise.race([
    new Promise(resolve => server.stdout.on("data", data => { if (/ready/i.test(data)) resolve(); })),
    exited.then(() => { throw new Error("Next failed to start. Check the production build and port 3189."); }),
  ]);

  const old = job("existing", "Software Engineer Intern, Search");
  (await recordSync(db, company, { jobs: [old] }));
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(origin);
  const violations = await audit(page);
  await page.getByRole("link", { name: "Get job alerts", exact: true }).click();
  await page.waitForURL(origin + "/alerts");
  violations.push(...await audit(page));
  const posts = [];
  page.on("request", req => { if (req.method() === "POST") posts.push(req.postData()); });
  const cv = page.getByLabel("Choose CV");
  await cv.setInputFiles("tests/fixtures/blank.pdf");
  await page.getByText(/No text found/).waitFor();
  for (const file of ["cv.pdf", "cv.docx"]) {
    await cv.setInputFiles("tests/fixtures/" + file);
    await page.getByText(file, { exact: true }).waitFor();
    assert.equal(await page.locator('[name="roles"]').inputValue(), "Software Engineer");
    assert.match(await page.locator('[name="skills"]').inputValue(), /Python/);
    assert.equal(await page.getByLabel("Graduation year").inputValue(), "2027");
  }
  assert.equal(posts.length, 0, "CV parsing should be local");
  await page.locator('[name="skills"]').fill("Python");
  await page.getByRole("button", { name: "Preview matches", exact: true }).click();
  await page.getByText(old.title, { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Subscribe", exact: true }).click();
  await page.getByText("Alert active", { exact: true }).first().waitFor();
  assert.ok(!posts.join("").includes("Asha Example"), "The name on the CV must stay local");
  const { owner } = (await db.prepare("SELECT owner FROM subscriptions").get());
  (await collect(db));
  assert.deepEqual((await inbox(db, owner)), [], "existing roles must stay out of new alerts");

  const match = job("new", "Software Engineer Intern, Payments");
  const other = job("unrelated", "Product Designer Intern");
  (await recordSync(db, company, { jobs: [old, match, other] }));
  (await collect(db));
  await page.reload();
  await page.locator(".batch").getByText(match.title, { exact: true }).waitFor();
  violations.push(...await audit(page));
  assert.equal(await page.getByText(other.title, { exact: true }).count(), 0);
  const alerted = async () => (await inbox(db, owner)).flatMap(batch => batch.jobs.map(role => role.title));
  assert.deepEqual((await alerted()), [match.title]);
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await page.locator(".badge").waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "Explore all" }).click();
  await page.getByRole("heading", { name: "My matches" }).waitFor();
  assert.equal(await page.locator(".card").count(), 2);
  await page.getByRole("link", { name: "My job alerts" }).click();

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  mobile.setDefaultTimeout(8000);
  await mobile.goto(origin + "/alerts");
  await mobile.locator('[name="roles"]').waitFor();
  assert.equal(await mobile.locator('[name="roles"]').inputValue(), "");
  assert.equal(await mobile.locator('[name="skills"]').inputValue(), "");
  assert.equal(await mobile.getByText(match.title, { exact: true }).count(), 0);
  assert.equal(await mobile.getByText("Alert active", { exact: true }).count(), 0);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile overflow");
  violations.push(...await audit(mobile));

  const pause = page.getByRole("button", { name: "Pause alerts", exact: true });
  await pause.click();
  await pause.waitFor({ state: "hidden" });
  assert.equal((await subscription(db, owner)).active, false);
  const later = job("later", "Software Engineer Intern, Platform");
  (await recordSync(db, company, { jobs: [old, match, other, later] }));
  (await collect(db));
  assert.deepEqual((await alerted()), [match.title]);
  await page.getByRole("button", { name: "Resume alerts" }).click();
  await pause.waitFor();
  await page.getByRole("button", { name: "Delete alert" }).click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await page.getByRole("button", { name: "Subscribe", exact: true }).waitFor();
  assert.equal((await subscription(db, owner)), null);
  assert.deepEqual((await alerted()), []);
  assert.deepEqual(violations, []);
});
