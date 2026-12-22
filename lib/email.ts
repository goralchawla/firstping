import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { Database } from "./db.ts";

export const emailSchema = `
  CREATE TABLE IF NOT EXISTS email_contacts (
    owner TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    token TEXT UNIQUE,
    "codeHash" BLOB,
    "requestedAt" INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE IF NOT EXISTS email_requests (
    "guestHash" BLOB NOT NULL,
    "addressHash" BLOB NOT NULL,
    "sentAt" INTEGER NOT NULL
  ) STRICT;
`;

export class PermanentEmailError extends Error {}

const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function mailbox(value: string) {
  const [local, host, ...extra] = value.split("@");
  return value.length <= 254 && local.length <= 64 && !!host && !extra.length && domain.test(host)
    && /^[a-z0-9_+%'!-]+(?:\.[a-z0-9_+%'!-]+)*$/i.test(local);
}

export function emailReady(): boolean {
  const from = process.env.FIRSTPING_FROM?.trim() ?? "";
  const origin = process.env.FIRSTPING_URL?.trim() ?? "";
  const url = URL.parse(origin);
  return !!process.env.RESEND_API_KEY?.trim() && mailbox(from.match(/^[^<>\r\n]+<([^<>]+)>$/)?.[1] ?? from)
    && url?.protocol === "https:" && domain.test(url.hostname) && !/\.(localhost|local|internal)$/.test(url.hostname)
    && (origin === url.origin || origin === url.origin + "/");
}

function requireEmail() {
  if (!emailReady()) throw new PermanentEmailError("Email delivery is not configured.");
}

export async function sendEmail(to: string, subject: string, text: string, idempotencyKey: string): Promise<void> {
  requireEmail();
  if (!mailbox(to) || !subject.trim() || /[\r\n]/.test(subject) || !/^[!-~]{1,256}$/.test(idempotencyKey)) {
    throw new PermanentEmailError("Invalid email details.");
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY!.trim(),
      "User-Agent": "FirstPing/0.1", "Content-Type": "application/json", "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ from: process.env.FIRSTPING_FROM!.trim(), to: [to], subject, text }),
  }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (response?.ok && typeof data?.id === "string" && data.id) return;
  // Never return provider error bodies, which may include the recipient or other private data.
  if (!response || response.ok || response.status >= 500 || [408, 429].includes(response.status)
    || data?.name === "concurrent_idempotent_requests") {
    throw new Error("Email service temporarily unavailable. Try again later.");
  }
  throw new PermanentEmailError("Email was rejected. Check the address and sender settings.");
}

const minute = 60_000;
const lifetime = 10 * minute;
const maxAttempts = 5;

// A database copy alone must not reveal short numeric codes or rate-limit addresses.
function hash(...parts: (string | number)[]) {
  return createHmac("sha256", process.env.RESEND_API_KEY!.trim())
    .update(JSON.stringify(["firstping/verification", ...parts])).digest();
}

export async function emailStatus(db: Database, owner: string) {
  const row = await db.prepare(`
    SELECT email, verified FROM email_contacts
    WHERE owner=? AND (verified=1 OR ("codeHash" IS NOT NULL AND "requestedAt">? AND attempts<?))
  `).get(owner, Date.now() - lifetime, maxAttempts);
  return { email: String(row?.email ?? ""), verified: row?.verified === 1, pending: row?.verified === 0 };
}

export async function requestCode(db: Database, owner: string, email: string): Promise<void> {
  requireEmail();
  email = typeof email === "string" ? email.trim() : "";
  if (!owner || !mailbox(email)) throw new Error("Enter a valid email address.");
  const now = Date.now();
  const code = String(randomInt(100000, 1000000));
  const digest = hash("code", owner, email, now, code);
  await db.transaction(async tx => {
    await tx.prepare("DELETE FROM email_contacts WHERE verified=0 AND \"requestedAt\"<=?").run(now - lifetime);
    await tx.prepare("DELETE FROM email_requests WHERE \"sentAt\"<=?").run(now - 60 * minute);
    // Atomically reserve one send per minute and at most five per hour, across guest changes.
    const reserved = await tx.prepare(`
      INSERT INTO email_requests
      SELECT ?, ?, ? FROM (
        SELECT count(*) AS n, max("sentAt") AS last FROM email_requests
        WHERE "guestHash"=? OR "addressHash"=?
      ) WHERE n<5 AND (last IS NULL OR last<=?-60000)
    `).run(hash("guest", owner), hash("address", email.toLowerCase()), now, hash("guest", owner), hash("address", email.toLowerCase()), now);
    if (!reserved.changes) throw new Error("Too many code requests. Wait a while before trying again.");

    // Reserve the row before sending. A concurrent removal must never recreate a contact.
    await tx.prepare(`
      INSERT INTO email_contacts (owner,email,"requestedAt") VALUES (?,?,?)
      ON CONFLICT(owner) DO UPDATE SET "requestedAt"=excluded."requestedAt", "codeHash"=NULL
    `).run(owner, email, now);
  });
  try {
    await sendEmail(email, "Verify your FirstPing email",
      `Your FirstPing verification code is ${code}. It expires in 10 minutes.\n\nIf you didn't request it, ignore this email.`,
      "verify/" + randomBytes(16).toString("hex"));
  } catch (error) {
    await db.prepare("DELETE FROM email_contacts WHERE owner=? AND \"requestedAt\"=? AND verified=0").run(owner, now);
    throw error;
  }
  const saved = await db.prepare(`
    UPDATE email_contacts SET email=?, verified=0, token=NULL, "codeHash"=?, attempts=0
    WHERE owner=? AND "requestedAt"=?
  `).run(email, digest, owner, now);
  if (!saved.changes) throw new Error("This verification request was cancelled.");
}

export async function verifyCode(db: Database, owner: string, code: string): Promise<void> {
  requireEmail();
  const invalid = new Error("Incorrect or expired code. Check your email or request a new code.");
  if (!owner || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) throw invalid;
  const pending = await db.prepare(`
    UPDATE email_contacts SET attempts=attempts+1
    WHERE owner=? AND verified=0 AND "codeHash" IS NOT NULL AND "requestedAt">? AND attempts<?
    RETURNING email, "codeHash", "requestedAt"
  `).get(owner, Date.now() - lifetime, maxAttempts);
  if (!pending) throw invalid;
  const expected = hash("code", owner, String(pending.email), Number(pending.requestedAt), code.trim());
  if (!timingSafeEqual(expected, pending.codeHash as Uint8Array)) throw invalid;
  const result = await db.prepare(`
    UPDATE email_contacts SET verified=1, token=?, "codeHash"=NULL, "requestedAt"=NULL, attempts=0
    WHERE owner=? AND "codeHash"=?
  `).run(randomBytes(32).toString("hex"), owner, expected);
  if (!result.changes) throw invalid;
}

export async function unsubscribeToken(db: Database, owner: string): Promise<string> {
  const row = await db.prepare("SELECT token FROM email_contacts WHERE owner=? AND verified=1").get(owner);
  if (!row?.token) throw new PermanentEmailError("Verify your email address first.");
  return String(row.token);
}

export async function unsubscribe(db: Database, token: string): Promise<void> {
  if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) {
    await db.prepare("DELETE FROM email_contacts WHERE token=?").run(token);
  }
}

export async function removeEmail(db: Database, owner: string): Promise<void> {
  await db.prepare("DELETE FROM email_contacts WHERE owner=?").run(owner);
}
