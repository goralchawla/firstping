import type { Database } from "./db.ts";
import { randomUUID } from "node:crypto";
import { matchJob, type Criteria } from "./matching.ts";
import { emailReady, emailStatus, unsubscribeToken } from "./email.ts";

export type Settings = Criteria & {
  instant: boolean; daily: boolean; time: string; zone: string; email: boolean;
};
export type Subscription = { settings: Settings; active: boolean; since: string };
type Entry = { id: number; title: string; company: string; source: string; location: string;
  type: string | null; mode: string | null; active: number; firstSeen: string; url: string; };
type Posting = Entry & { description: string; publishedAt: string | null };
export type Summary = Entry & { reasons: string[]; warnings: string[] };
export type Preview = { count: number; jobs: Summary[] };
export type Batch = {
  id: string; kind: "instant" | "daily"; issued: string; seen: number;
  status: string | null; jobs: Summary[];
};

export const alertSchema = `
  CREATE TABLE IF NOT EXISTS subscriptions (
    owner TEXT PRIMARY KEY, settings TEXT NOT NULL, active INTEGER NOT NULL,
    since TEXT NOT NULL, cursor INTEGER NOT NULL, "lastDigest" TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
    kind TEXT NOT NULL, issued TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
    contact TEXT, status TEXT, attempts INTEGER NOT NULL DEFAULT 0, "nextTry" TEXT, body TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS inbox ON batches(owner, issued DESC);
  CREATE TABLE IF NOT EXISTS matches (
    owner TEXT NOT NULL REFERENCES subscriptions ON DELETE CASCADE,
    job INTEGER NOT NULL REFERENCES jobs, kind TEXT NOT NULL, reason TEXT NOT NULL,
    batch TEXT REFERENCES batches ON DELETE CASCADE, PRIMARY KEY(owner,job,kind)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS by_batch ON matches(batch);
  CREATE TABLE IF NOT EXISTS worker (id INTEGER PRIMARY KEY, heartbeat TEXT NOT NULL) STRICT;
  CREATE TRIGGER IF NOT EXISTS disconnect_mail AFTER DELETE ON email_contacts BEGIN
    UPDATE subscriptions SET settings=json_set(settings,'$.email',json('false')) WHERE owner=OLD.owner;
    UPDATE batches SET status='cancelled',"nextTry"=NULL,contact=NULL,body=NULL WHERE owner=OLD.owner
      AND status IN ('pending','retry');
  END;
`;

export function validate(input: Settings): Settings {
  function terms(value: string[], max: number) {
    if (!Array.isArray(value) || value.length > max ||
      value.some(s => typeof s !== "string" || !s.trim() || s.length > 60 || /[\x00-\x1f]/.test(s))) {
      throw new Error(`Enter up to ${max} short terms, separated by commas.`);
    }
    return [...new Set(value.map(s => s.trim()))];
  }
  const roles = terms(input.roles, 6);
  const skills = terms(input.skills, 40);
  if (!roles.length && !skills.length) throw new Error("Add at least one role or skill.");
  const { location, type, mode, experience, graduation, earlyCareer, instant, daily, time, zone, email } = input;
  if (![earlyCareer, instant, daily, email].every(flag => typeof flag === "boolean")
    || typeof location !== "string" || !/^[a-zA-Z ]{0,50}$/.test(location)
    || !["", "Full-time", "Internship", "Contract", "Part-time"].includes(type)
    || !["", "Remote", "Hybrid", "On-site"].includes(mode)) throw new Error("Check your job preferences.");
  if (experience !== null && (!Number.isInteger(experience) || experience < 0 || experience > 60)) {
    throw new Error("Enter 0 to 60 years of experience, or leave it blank.");
  }
  if (graduation !== null && (!Number.isInteger(graduation) || graduation < 1950 || graduation > 2100)) {
    throw new Error("Check the graduation year.");
  }
  if (!instant && !daily) throw new Error("Select instant alerts, a daily digest or both.");
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    || typeof zone !== "string" || zone.length > 64) throw new Error("Check the delivery time.");
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); }
  catch { throw new Error("Choose a valid time zone."); }
  return { roles, skills, location, type, mode, experience, graduation, earlyCareer, instant, daily, time, zone, email };
}

export async function subscription(db: Database, owner: string): Promise<Subscription | null> {
  const row = await db.prepare("SELECT settings, active, since FROM subscriptions WHERE owner=?").get(owner);
  return row ? { settings: JSON.parse(String(row.settings)), active: !!row.active, since: String(row.since) } : null;
}

// The local calendar day is the digest key, including on clock changes.
function localTime(now: string, zone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(now));
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export async function saveSubscription(db: Database, owner: string, input: Settings, active = true,
  now = new Date().toISOString()) {
  if (!owner) throw new Error("Missing guest session");
  const settings = validate(input);
  if (active && settings.email && (!emailReady() || !(await emailStatus(db, owner)).verified)) {
    throw new Error("Verify your email address first.");
  }
  await db.transaction(async db => {
    const old = await subscription(db, owner);
    const encoded = JSON.stringify(settings);
    if (old?.active === active && JSON.stringify(old.settings) === encoded) return;
    const local = localTime(now, settings.zone);
    if (old?.active && active && JSON.stringify({
      ...old.settings, time: settings.time, zone: settings.zone,
    }) === encoded) {
      // Moving the digest time must preserve overnight discoveries and any pending retries.
      await db.prepare(`UPDATE subscriptions SET settings=?,
        "lastDigest"=CASE WHEN ?>=? THEN ? ELSE "lastDigest" END WHERE owner=?`)
        .run(encoded, local.time, settings.time, local.date, owner);
      return;
    }
    // Never backfill the catalogue when starting, resuming or replacing criteria.
    await db.prepare(`INSERT INTO subscriptions VALUES (?,?,?,?,(SELECT coalesce(max(id),0) FROM jobs),?)
      ON CONFLICT(owner) DO UPDATE SET settings=excluded.settings, active=excluded.active,
        since=excluded.since, cursor=excluded.cursor, "lastDigest"=excluded."lastDigest"`)
      .run(owner, encoded, Number(active), now, local.time >= settings.time ? local.date : "");
    await db.prepare("DELETE FROM matches WHERE owner=? AND batch IS NULL").run(owner);
    await db.prepare(`UPDATE batches SET status='cancelled', "nextTry"=NULL, body=NULL, contact=NULL
      WHERE owner=? AND status IN ('pending','retry')`).run(owner);
  });
}

const fields = `j.id, j.source, j.title, s.company, j.location, j.type, j.mode, j.url, j.active, j."firstSeen"`;
const postings = `SELECT ${fields}, j.description, j."publishedAt" FROM jobs j
  JOIN sources s ON s.id=j.source WHERE j.active=1 AND s.error IS NULL`;

export async function currentMatches(db: Database, criteria: Settings): Promise<Summary[]> {
  const matches: Summary[] = [];
  const query = db.prepare(postings + " ORDER BY coalesce(j.\"publishedAt\",j.\"firstSeen\") DESC, j.id DESC");
  for (const item of await query.all()) {
    const job = item as Posting;
    const result = matchJob(criteria, job);
    if (!result.matches) continue;
    const { description, publishedAt, ...summary } = job;
    matches.push({ ...summary, reasons: result.reasons, warnings: result.warnings });
  }
  return matches;
}

export async function preview(db: Database, input: Settings): Promise<Preview> {
  const jobs: Summary[] = [];
  let count = 0;
  for (const match of await currentMatches(db, validate(input))) {
    count++;
    if (jobs.length < 20) jobs.push(match);
  }
  return { jobs, count };
}

export async function batchJobs(db: Database, owner: string, batch: string, recheck?: Settings): Promise<Summary[]> {
  return (await db.prepare(`SELECT ${fields}, m.reason, s.error, j.description FROM matches m JOIN jobs j ON j.id=m.job
    JOIN sources s ON s.id=j.source WHERE m.owner=? AND m.batch=? ORDER BY j.id DESC`)
    .all(owner, batch)).map(({ reason, description, error, ...job }) => {
      if (!recheck) return { ...job, ...JSON.parse(String(reason)) };
      const hit = matchJob(recheck, { ...job, description } as Posting);
      return { ...job, active: !error && hit.matches ? job.active : 0, reasons: hit.reasons, warnings: hit.warnings };
    });
}

export async function unread(db: Database, owner: string) {
  return Number((await db.prepare("SELECT count(*) AS n FROM batches WHERE owner=? AND seen=0").get(owner))!.n);
}

export async function inbox(db: Database, owner: string): Promise<Batch[]> {
  const rows = await db.prepare(`SELECT id, kind, issued, seen, status FROM batches
    WHERE owner=? ORDER BY issued DESC, kind ASC, id DESC LIMIT 50`).all(owner);
  return Promise.all(rows.map(async row => ({ ...row, jobs: await batchJobs(db, owner, String(row.id)) } as Batch)));
}

export async function collect(db: Database, now = new Date().toISOString(), dailyRun = false) {
  await db.transaction(async db => {
    const latest = Number((await db.prepare("SELECT coalesce(max(id),0) AS n FROM jobs").get())!.n);
    const add = db.prepare("INSERT INTO matches VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING");
    const enqueue = db.prepare(`INSERT INTO batches(id,owner,kind,issued,contact,status,"nextTry")
      VALUES (?,?,?,?,?,?,?)`);
    for (const row of await db.prepare("SELECT * FROM subscriptions WHERE active=1").all()) {
      const owner = String(row.owner);
      const settings: Settings = JSON.parse(String(row.settings));
      const local = localTime(now, settings.zone);
      const due = settings.daily && (dailyRun || local.time >= settings.time) && row.lastDigest !== local.date;
      if (!due && row.cursor === latest) continue;
      const token = settings.email && (await emailStatus(db, owner)).verified ? await unsubscribeToken(db, owner) : null;
      async function issue(kind: "instant" | "daily") {
        const id = randomUUID();
        await enqueue.run(id, owner, kind, now, token, token ? "pending" : null, now);
        return id;
      }
      const newJobs = await db.prepare(postings + ` AND j.id>? AND (j."publishedAt" IS NULL OR j."publishedAt">=?)
        ORDER BY j.id`).all(row.cursor, row.since) as Posting[];
      for (const job of newJobs) {
        const hit = matchJob(settings, job);
        if (!hit.matches) continue;
        const reason = JSON.stringify({ reasons: hit.reasons, warnings: hit.warnings });
        if (settings.instant) await add.run(owner, job.id, "instant", reason, await issue("instant"));
        if (settings.daily) await add.run(owner, job.id, "daily", reason, null);
      }
      if (due) {
        // Re-check pending jobs against current descriptions, closures and source health.
        const pending = await db.prepare(postings + ` AND j.id IN
          (SELECT job FROM matches WHERE owner=? AND batch IS NULL)`).all(owner) as Posting[];
        // Defer unverified listings to the next digest after recovery.
        await db.prepare(`DELETE FROM matches WHERE owner=? AND batch IS NULL AND job IN
          (SELECT j.id FROM jobs j JOIN sources s ON s.id=j.source WHERE j.active=0 OR s.error IS NULL)`).run(owner);
        let digest: string | undefined;
        for (const job of pending) {
          const hit = matchJob(settings, job);
          if (!hit.matches) continue;
          digest ??= await issue("daily");
          await add.run(owner, job.id, "daily", JSON.stringify({reasons: hit.reasons, warnings: hit.warnings}), digest);
        }
      }
      await db.prepare("UPDATE subscriptions SET cursor=?, \"lastDigest\"=? WHERE owner=?")
        .run(latest, due ? local.date : row.lastDigest, owner);
    }
  });
}
