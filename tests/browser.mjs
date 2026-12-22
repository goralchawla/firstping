import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { openDatabase, recordSync } from "../lib/store.ts";

async function audit(page) {
  await page.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
  return page.evaluate(async () => {
    const results = await window.axe.run({ runOnly: { type: "tag", values:
      ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return results.violations.map(v => [location.pathname, v.id,
      v.nodes.slice(0, 3).map(n => [n.target.join(" "), n.failureSummary])]);
  });
}

const company = { id: "greenland", company: "Example Company", provider: "greenhouse", board: "fixture", hosts: ["jobs.example"] };
const job = (externalId, title) => ({ externalId, title, location: "Pune", type: "Internship", mode: "Hybrid",
  publishedAt: null, url: "https://jobs.example/" + externalId, description: "Build APIs using Python." });

test("public browsing stays separate from the private CV profile", { timeout: 60_000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "firstping-browser-"));
  const file = join(dir, "test.sqlite");
  const db = openDatabase(file);
  await recordSync(db, company, { jobs: [job("existing", "Software Engineer Intern, Search")] });
  const startServer = (port, mode) => spawn(process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
      env: { ...process.env, FIRSTPING_DB: file, FIRSTPING_MODE: mode, FIRSTPING_PERSONAL_KEY: "browser-test-key",
        RESEND_API_KEY: "", FIRSTPING_FROM: "", FIRSTPING_URL: "", NEXT_TELEMETRY_DISABLED: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
  const servers = [startServer(3189, "public"), startServer(3190, "personal")];
  const exited = servers.map(server => once(server, "exit"));
  let browser;
  t.after(async () => {
    await browser?.close();
    for (const server of servers) server.kill();
    await Promise.all(exited);
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await Promise.all(servers.map((server, i) => Promise.race([
    new Promise(resolve => server.stdout.on("data", data => { if (/ready/i.test(data)) resolve(); })),
    exited[i].then(() => { throw new Error("Next failed to start. Check the production build and test port."); }),
  ])));

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const publicPage = await browser.newPage();
  publicPage.setDefaultTimeout(8000);
  await publicPage.goto("http://127.0.0.1:3189");
  const violations = await audit(publicPage);
  assert.equal(await publicPage.getByRole("link", { name: "My profile" }).count(), 0);
  await publicPage.getByRole("button", { name: /Save Software Engineer Intern/ }).first().click();
  await publicPage.getByRole("button", { name: /Unsave Software Engineer Intern/ }).first().waitFor();
  const privateRoute = await publicPage.goto("http://127.0.0.1:3189/profile");
  assert.equal(publicPage.url(), "http://127.0.0.1:3189/profile");
  assert.equal(privateRoute.status(), 404);
  assert.equal(await publicPage.getByRole("heading", { name: "My CV and morning email" }).count(), 0);

  const privatePage = await browser.newPage();
  privatePage.setDefaultTimeout(8000);
  await privatePage.goto("http://127.0.0.1:3190/profile");
  await privatePage.locator('[name="roles"]').waitFor();
  const cv = privatePage.getByLabel("Choose CV");
  await cv.setInputFiles("tests/fixtures/cv.pdf");
  await privatePage.getByText("cv.pdf", { exact: true }).waitFor();
  assert.equal(await privatePage.locator('[name="roles"]').inputValue(), "Software Engineer");
  assert.match(await privatePage.locator('[name="skills"]').inputValue(), /Python/);
  assert.equal(await privatePage.getByLabel("Graduation year").inputValue(), "2027");
  violations.push(...await audit(privatePage));
  assert.deepEqual(violations, []);
});
