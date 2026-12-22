import type { Database } from "./db.ts";
import { batchJobs, personalProfile } from "./alerts.ts";
import { emailReady, emailStatus, PermanentEmailError, sendEmail, unsubscribeToken } from "./email.ts";

// Persist the exact message before submitting it. A crash after acceptance can
// then retry with the same provider key and payload inside its 24-hour window.
export async function deliver(db: Database, now = new Date().toISOString()) {
  if (!emailReady()) return;
  const due = await db.prepare(`SELECT id FROM batches WHERE status IN ('pending','retry') AND "nextTry"<=?
    ORDER BY issued LIMIT 40`).all(now);
  for (const { id } of due) {
    const lease = new Date(Date.parse(now) + 90_000).toISOString();
    const row = await db.prepare(`UPDATE batches SET "nextTry"=?, attempts=attempts+1
      WHERE id=? AND status IN ('pending','retry') AND "nextTry"<=? RETURNING *`).get(lease, id, now);
    if (!row) continue;
    const owner = String(row.owner);
    const sub = await personalProfile(db, owner);
    const recipient = await emailStatus(db, owner);
    const finish = (status: string) => db.prepare(`UPDATE batches SET status=?,contact=NULL,body=NULL,"nextTry"=NULL
      WHERE id=? AND "nextTry"=?`).run(status, id, lease);
    if (!sub?.active || !sub.settings.email || !recipient.verified || row.contact !== await unsubscribeToken(db, owner)) {
      await finish("cancelled");
      continue;
    }
    if (Date.parse(now) - Date.parse(String(row.issued)) >= 23 * 3600_000) {
      await finish("failed");
      continue;
    }
    const batch = await batchJobs(db, owner, String(id), sub.settings);
    const jobs = batch.filter(job => job.active);
    if (!jobs.length || (row.body && (batch.length !== jobs.length ||
      jobs.some(job => !String(row.body).includes(job.url))))) {
      await finish("cancelled");
      continue;
    }
    const subject = "Your FirstPing morning job digest";
    const origin = new URL(process.env.FIRSTPING_URL!).origin;
    const body = String(row.body ?? (jobs.map(job => [
      job.title + " at " + job.company, [job.location, job.mode, job.type].filter(Boolean).join(" · "),
      "Found " + new Date(job.firstSeen).toLocaleString("en-IN", { timeZone: sub.settings.zone }) + " " + sub.settings.zone,
      job.reasons.join(" · "), job.warnings.join(" "), job.url,
    ].filter(Boolean).join("\n")).join("\n\n") +
      "\n\nManage your private CV profile at " + origin + "/profile" +
      "\nStop this email at " + origin + "/unsubscribe#" + row.contact));
    await db.prepare("UPDATE batches SET body=? WHERE id=?").run(body, id);
    try {
      await sendEmail(recipient.email, subject, body, "alerts/" + id);
      await finish("sent");
    } catch (error) {
      if (error instanceof PermanentEmailError || Number(row.attempts) >= 6) {
        await finish("failed");
      } else {
        const retry = new Date(Date.parse(now) + 60_000 * 2 ** Number(row.attempts)).toISOString();
        await db.prepare("UPDATE batches SET status='retry',\"nextTry\"=? WHERE id=? AND \"nextTry\"=?").run(retry, id, lease);
      }
    }
  }
}
