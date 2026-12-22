import { setTimeout as wait } from "node:timers/promises";
import { collect } from "../lib/alerts.ts";
import { deliver } from "../lib/delivery.ts";
import { fetchJobs } from "../lib/feeds.ts";
import { database, recordSync } from "../lib/store.ts";
import { employers } from "../lib/employers.ts";

const watch = process.argv.includes("--watch");
const ids = process.argv.slice(2).filter(arg => arg !== "--watch");
const sources = ids.length ? employers.filter(s => ids.includes(s.id)) : employers;
if (ids.some(id => !sources.some(source => source.id === id))) {
  throw new Error(`Choose a source from ${employers.map(s => s.id).join(", ")}`);
}

const db = database();
async function alerts() {
  await collect(db);
  if (watch) await db.prepare("INSERT INTO worker VALUES (1,?) ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat").run(new Date().toISOString());
  await deliver(db);
}

const interval = 10 * 60_000;
const retries = new Map<string, { delay: number; at: number }>();
do {
  for (const source of sources) {
    const retry = retries.get(source.id);
    if (retry && Date.now() < retry.at) continue;
    try {
      const jobs = await fetchJobs(source);
      await recordSync(db, source, { jobs });
      retries.delete(source.id);
      console.log(`${source.company}: ${jobs.length} India openings`);
    } catch (e) {
      const error = e instanceof Error ? e.message : "Failed to sync";
      await recordSync(db, source, { error });
      console.error(`${source.company}: ${error}. Keeping previous listings.`);
      if (!watch) process.exitCode = 1;
      const delay = Math.min((retry?.delay ?? interval) * 2, 60 * 60_000);
      retries.set(source.id, { delay, at: Date.now() + delay });
    }
  }
  await alerts();
  if (watch) {
    const next = Date.now() + interval;
    while (Date.now() < next) {
      await wait(Math.min(60_000, next - Date.now()));
      await alerts();
    }
  }
} while (watch);
await db.close();
