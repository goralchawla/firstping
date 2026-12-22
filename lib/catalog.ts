import type { Database } from "./db.ts";
import type { Listing } from "./feeds.ts";
import { currentMatches, subscription } from "./alerts.ts";

export const views = ["explore", "saved", "applications", "watchlist"] as const;
export type View = typeof views[number];
export const stages = ["Applied", "Interview", "Offer", "Rejected", "Withdrawn"] as const;
export type Stage = typeof stages[number];
export const pageSize = 20;

export type Company = {
  id: string; company: string; provider: string; lastSuccess: string | null;
  error: string | null; following: number; openings: number;
};

export type Job = Omit<Listing, "externalId" | "description" | "url"> & {
  id: number; company: string; source: string; active: number; firstSeen: string;
  lastSeen: string; saved: number; stage: Stage | null;
};

export type Details = Job & Pick<Listing, "description" | "url">;

export async function catalog(db: Database, owner: string, params: URLSearchParams) {
  const companies = (await db.prepare(`
    SELECT s.id, s.company, s.provider, s."lastSuccess", s.error, count(j.id) AS openings,
           CASE WHEN f.owner IS NOT NULL THEN 1 ELSE 0 END AS following
    FROM sources s LEFT JOIN jobs j ON j.source=s.id AND j.active=1
    LEFT JOIN follows f ON f.source=s.id AND f.owner=?
    GROUP BY s.id, f.owner ORDER BY lower(s.company)
  `).all(owner)).map(row => ({ ...row })) as Company[];

  const locations = (await db.prepare("SELECT DISTINCT location FROM jobs")
    .all()).flatMap(r => String(r.location).split(", "));

  const get = (key: string) => params.get(key)?.trim() ?? "";
  const view = views.find(v => v === get("view")) ?? "explore";
  const values = [owner, owner, owner];
  const filters = [];
  if (view === "saved") filters.push("b.job IS NOT NULL");
  else if (view === "applications") filters.push("a.job IS NOT NULL");
  else filters.push("j.active=1");
  if (view === "watchlist") filters.push("f.source IS NOT NULL");
  if (view === "explore" && get("matches") === "1") {
    const sub = await subscription(db, owner);
    const ids = sub ? (await currentMatches(db, sub.settings)).map(job => job.id) : [];
    filters.push(ids.length ? "j.id IN (" + ids.map(() => "?").join(",") + ")" : "1=0");
    values.push(...ids.map(String));
  }

  if (get("q")) {
    filters.push("instr(lower(j.title || ' ' || s.company || ' ' || j.description), lower(?)) > 0");
    values.push(get("q").slice(0, 120));
  }
  if (get("location")) {
    filters.push("instr(', ' || j.location || ', ', ', ' || ? || ', ') > 0");
    values.push(get("location"));
  }
  for (const [key, column] of Object.entries({type: "j.type", mode: "j.mode", company: "s.company", stage: "a.stage"})) {
    if (get(key) === "unknown" && (key === "type" || key === "mode")) {
      filters.push(column + " IS NULL");
    } else if (get(key)) {
      filters.push(column + "=?");
      values.push(get(key));
    }
  }
  if (["1", "7", "30"].includes(get("days"))) {
    filters.push("j.\"publishedAt\">=?");
    values.push(new Date(Date.now() - Number(get("days")) * 86400000).toISOString());
  }

  const from = `
    FROM jobs j JOIN sources s ON s.id=j.source
    LEFT JOIN bookmarks b ON b.job=j.id AND b.owner=?
    LEFT JOIN applications a ON a.job=j.id AND a.owner=?
    LEFT JOIN follows f ON f.source=j.source AND f.owner=?
    WHERE ${filters.join(" AND ")}`;
  // The default is a title-based ordering, never an assertion of eligibility.
  const byLevel = `CASE
    WHEN j.type='Internship' AND (lower(j.title) LIKE '%engineer%' OR lower(j.title) LIKE '%software%'
      OR lower(j.title) LIKE '%developer%' OR lower(j.title) LIKE '%machine learning%'
      OR lower(j.title) LIKE '%data scien%') THEN -1
    WHEN j.type='Internship' THEN 0
    WHEN lower(j.title) LIKE '%manager%' OR lower(j.title) LIKE '%senior%'
      OR lower(j.title) LIKE '%director%' OR lower(j.title) LIKE '%principal%' THEN 3
    WHEN lower(j.title) LIKE '%junior %' OR lower(j.title) LIKE '%new grad%'
      OR lower(j.title) LIKE '%entry level%' OR lower(j.title) LIKE '%trainee%'
      OR lower(j.title) LIKE '%engineer i' OR lower(j.title) LIKE '%sde i'
      OR lower(j.title) LIKE 'associate %' THEN 1 ELSE 2 END,
    coalesce(j."publishedAt", j."firstSeen") DESC`;
  const defaultOrder = view === "saved" ? `b."savedAt" DESC`
    : view === "applications" ? `a."updatedAt" DESC` : byLevel;
  const order = get("sort") === "posted" ? `j."publishedAt" DESC NULLS LAST`
    : get("sort") === "found" ? `j."firstSeen" DESC` : defaultOrder;
  // A sync or a stage change can move the selected job to a different page.
  const id = Number(get("job"));
  const counts = (await db.prepare(`
    SELECT count(*) AS total, max(CASE WHEN id=? THEN position END) AS position
    FROM (SELECT j.id, row_number() OVER (ORDER BY ${order}, j.id DESC) AS position ${from})
  `).get(Number.isSafeInteger(id) ? id : 0, ...values))!;
  const total = Number(counts.total);
  const pages = Math.ceil(total / pageSize);
  const requested = Math.floor(Number(get("page"))) || 1;
  const page = counts.position ? Math.ceil(Number(counts.position) / pageSize)
    : Math.max(1, Math.min(pages, requested));
  const jobs = await db.prepare(`
    SELECT j.id, j.source, j.title, j.location, j.mode, j.type, j."publishedAt", j."firstSeen",
           j."lastSeen", j.active, s.company, CASE WHEN b.job IS NOT NULL THEN 1 ELSE 0 END AS saved, a.stage
    ${from} ORDER BY ${order}, j.id DESC LIMIT ? OFFSET ?
  `).all(...values, pageSize, (page - 1) * pageSize) as Job[];

  const selected = jobs.find(j => j.id === id);
  const job = get("job") ? selected : jobs[0];
  const details = job && {
    ...job, ...await db.prepare("SELECT description, url FROM jobs WHERE id=?").get(job.id),
  } as Details | undefined;
  return {
    companies, locations: [...new Set(locations)].sort(), view, jobs, details,
    total, page, pages, showDetails: !!selected,
  };
}

export type Change =
  | { action: "save"; id: number; enabled: boolean }
  | { action: "follow"; id: string; enabled: boolean }
  | { action: "track"; id: number; stage: Stage | null }
  | { action: "clear" };

export async function change(db: Database, owner: string, input: Change) {
  if (!owner) throw new Error("Missing session");
  if (input.action === "save" || input.action === "track") {
    if (!Number.isSafeInteger(input.id) || input.id < 1) throw new Error("Invalid job");
  }
  if (input.action === "follow" && typeof input.id !== "string") throw new Error("Invalid company");
  if ((input.action === "save" || input.action === "follow") && typeof input.enabled !== "boolean") {
    throw new Error("Invalid state");
  }
  const now = new Date().toISOString();
  switch (input.action) {
    case "save":
      if (input.enabled) await db.prepare("INSERT INTO bookmarks VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(owner, input.id, now);
      else await db.prepare("DELETE FROM bookmarks WHERE owner=? AND job=?").run(owner, input.id);
      break;
    case "follow":
      if (input.enabled) await db.prepare("INSERT INTO follows VALUES (?, ?) ON CONFLICT DO NOTHING").run(owner, input.id);
      else await db.prepare("DELETE FROM follows WHERE owner=? AND source=?").run(owner, input.id);
      break;
    case "track":
      if (input.stage === null) {
        await db.prepare("DELETE FROM applications WHERE owner=? AND job=?").run(owner, input.id);
      } else if (stages.includes(input.stage)) {
        await db.prepare(`INSERT INTO applications VALUES (?, ?, ?, ?)
          ON CONFLICT(owner, job) DO UPDATE SET stage=excluded.stage, "updatedAt"=excluded."updatedAt"`)
          .run(owner, input.id, input.stage, now);
      } else throw new Error("Invalid stage");
      break;
    case "clear":
      await db.transaction(async db => {
        for (const table of ["bookmarks", "applications", "follows", "subscriptions", "email_contacts"]) {
          await db.prepare(`DELETE FROM ${table} WHERE owner=?`).run(owner);
        }
      });
      break;
    default: throw new Error("Invalid action");
  }
}
