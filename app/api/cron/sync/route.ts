import { timingSafeEqual } from "node:crypto";
import { collect } from "../../../../lib/alerts.ts";
import { deliver } from "../../../../lib/delivery.ts";
import { employers } from "../../../../lib/employers.ts";
import { fetchJobs } from "../../../../lib/feeds.ts";
import { database, recordSync } from "../../../../lib/store.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response("Schedule unavailable", { status: 503 });
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const db = database();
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
  await db.prepare("INSERT INTO worker VALUES (1,?) ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat")
    .run(new Date().toISOString());
  await collect(db);
  await deliver(db);
  await db.close();
  return Response.json({ ok: true, synced: employers.length - failed, failed });
}
