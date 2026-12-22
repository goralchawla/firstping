import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sqliteDatabase, postgresDatabase, type Database } from "./db.ts";
import type { Listing, Source } from "./feeds.ts";
import { alertSchema } from "./alerts.ts";
import { emailSchema } from "./email.ts";

export function openDatabase(file = process.env.FIRSTPING_DB ?? "data/firstping.sqlite") {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      company TEXT NOT NULL,
      provider TEXT NOT NULL,
      board TEXT NOT NULL,
      checkedAt TEXT NOT NULL,
      lastSuccess TEXT,
      error TEXT,
      UNIQUE (provider, board)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY,
      source TEXT NOT NULL REFERENCES sources(id),
      externalId TEXT NOT NULL,
      title TEXT NOT NULL,
      location TEXT NOT NULL,
      mode TEXT,
      type TEXT,
      publishedAt TEXT,
      url TEXT NOT NULL,
      description TEXT NOT NULL,
      firstSeen TEXT NOT NULL,
      lastSeen TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE (source, externalId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bookmarks (
      owner TEXT NOT NULL,
      job INTEGER NOT NULL REFERENCES jobs(id),
      savedAt TEXT NOT NULL,
      PRIMARY KEY (owner, job)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS follows (
      owner TEXT NOT NULL,
      source TEXT NOT NULL REFERENCES sources(id),
      PRIMARY KEY (owner, source)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS applications (
      owner TEXT NOT NULL,
      job INTEGER NOT NULL REFERENCES jobs(id),
      stage TEXT NOT NULL CHECK (stage IN ('Applied','Interview','Offer','Rejected','Withdrawn')),
      updatedAt TEXT NOT NULL,
      PRIMARY KEY (owner, job)
    ) STRICT;
  `);
  const hasLegacyProfile = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='subscriptions'").get();
  const hasPersonalProfile = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_profiles'").get();
  if (hasLegacyProfile && !hasPersonalProfile) db.exec("ALTER TABLE subscriptions RENAME TO personal_profiles");
  db.exec(`${emailSchema}${alertSchema}`);
  return sqliteDatabase(db);
}

let localConnection: Database;
export function database(owner?: string) {
  if (process.env.DATABASE_URL) return postgresDatabase(owner);
  return localConnection ??= openDatabase();
}

export type Employer = Source & { id: string; company: string };

export async function recordSync(
  db: Database, source: Employer,
  result: { jobs: Listing[] } | { error: string }, checkedAt = new Date().toISOString(),
) {
  await db.transaction(async db => {
    const { id, company, provider, board } = source;
    await db.prepare(`
      INSERT INTO sources (id, company, provider, board, "checkedAt", "lastSuccess", error)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET company=excluded.company, "checkedAt"=excluded."checkedAt",
        "lastSuccess"=COALESCE(excluded."lastSuccess", sources."lastSuccess"), error=excluded.error
    `).run(id, company, provider, board, checkedAt,
      "jobs" in result ? checkedAt : null, "error" in result ? result.error : null);

    // Reconcile a complete snapshot atomically. A failure only updates source health.
    if ("jobs" in result) {
      await db.prepare("UPDATE jobs SET active=0 WHERE source=? AND active=1").run(id);
      const columns = 11;
      const chunkSize = 50;
      for (let offset = 0; offset < result.jobs.length; offset += chunkSize) {
        const batch = result.jobs.slice(offset, offset + chunkSize);
        const rows = batch.map(() => `(${Array(columns).fill("?").join(", ")})`).join(", ");
        const values = batch.flatMap(job => [id, job.externalId, job.title, job.location,
          job.mode, job.type, job.publishedAt, job.url, job.description, checkedAt, checkedAt]);
        await db.prepare(`
          INSERT INTO jobs (source, "externalId", title, location, mode, type, "publishedAt",
                            url, description, "firstSeen", "lastSeen")
          VALUES ${rows}
          ON CONFLICT(source, "externalId") DO UPDATE SET
            title=excluded.title, location=excluded.location, mode=excluded.mode,
            type=excluded.type, "publishedAt"=excluded."publishedAt", url=excluded.url,
            description=excluded.description, "lastSeen"=excluded."lastSeen", active=1
        `).run(...values);
      }
    }
  });
}
