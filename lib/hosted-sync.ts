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
      const checks = await Promise.all(employers.map(async source => {
        try {
          return { source, result: { jobs: await fetchJobs(source) } as const };
        } catch (error) {
          const message = error instanceof Error ? error.message : "Feed sync failed";
          return { source, result: { error: message } as const };
        }
      }));

      // Board fetches stay parallel; two snapshot writes leave a pool connection
      // available for page reads while large job batches are saved.
      let next = 0;
      let failed = 0;
      const persist = async () => {
        while (next < checks.length) {
          const check = checks[next++];
          try {
            await recordSync(db, check.source, check.result);
            if ("error" in check.result) {
              failed++;
              console.error("FirstPing feed sync failed", check.source.id, check.result.error);
            }
          } catch (error) {
            failed++;
            console.error("FirstPing source persistence failed", check.source.id,
              error instanceof Error ? error.message : "Database write failed");
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, checks.length) }, () => persist()));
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
