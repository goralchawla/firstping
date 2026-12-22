import { after } from "next/server";
import { collect } from "./alerts.ts";
import { deliver } from "./delivery.ts";
import { employers } from "./employers.ts";
import { fetchJobs } from "./feeds.ts";
import { database, recordSync } from "./store.ts";
import { personalMode } from "./mode.ts";

const interval = 6 * 60 * 60_000;

// A shared database claim prevents page visits and schedule runs from
// overlapping the same source refresh.
export async function refreshAndDeliver() {
  const db = database();
  const now = new Date();
  const claim = await db.prepare(`
    INSERT INTO worker(id,heartbeat) VALUES (1,?)
    ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat
    WHERE worker.heartbeat < ? RETURNING id
  `).get(now.toISOString(), new Date(now.getTime() - interval).toISOString());
  try {
    if (claim) {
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
      if (failed) console.warn("FirstPing feed sync finished with source errors", failed);
    }
    await collect(db);
    await deliver(db);
  } catch (error) {
    console.error("FirstPing hosted sync failed", error instanceof Error ? error.message : "Unknown error");
    throw error;
  } finally {
    await db.close();
  }
}

// Keep results fresh during an open session. Vercel's private schedule handles
// refresh and delivery when nobody has the site open.
export function scheduleHostedSync() {
  if (!process.env.VERCEL || !personalMode()) return;
  after(async () => {
    try {
      await refreshAndDeliver();
    } catch {
      // The scheduled task and app logs contain the failure details.
    }
  });
}
