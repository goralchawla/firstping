import { after } from "next/server";
import { collect } from "./alerts.ts";
import { deliver } from "./delivery.ts";
import { employers } from "./employers.ts";
import { fetchJobs } from "./feeds.ts";
import { database, recordSync } from "./store.ts";

const interval = 10 * 60_000;

// Run only after an authenticated page response, and claim a shared cooldown
// in Postgres so several visitors cannot start overlapping feed imports.
export function scheduleHostedSync() {
  if (!process.env.VERCEL) return;
  after(async () => {
    const db = database();
    const now = new Date();
    const claim = await db.prepare(`
      INSERT INTO worker(id,heartbeat) VALUES (1,?)
      ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat
      WHERE worker.heartbeat < ? RETURNING id
    `).get(now.toISOString(), new Date(now.getTime() - interval).toISOString());
    if (!claim) { await db.close(); return; }
    try {
      const results = await Promise.allSettled(employers.map(async source => {
        try {
          await recordSync(db, source, { jobs: await fetchJobs(source) });
          return true;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Feed sync failed";
          console.error("FirstPing feed sync failed", source.id, message);
          await recordSync(db, source, { error: message });
          return false;
        }
      }));
      const failed = results.filter(result => result.status === "rejected" || !result.value).length;
      await collect(db);
      await deliver(db);
      if (failed) console.warn("FirstPing feed sync finished with source errors", failed);
    } catch (error) {
      console.error("FirstPing hosted sync failed", error instanceof Error ? error.message : "Unknown error");
    } finally {
      await db.close();
    }
  });
}
