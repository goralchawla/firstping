import { createHash } from "node:crypto";

export type FirstPingMode = "personal" | "public";

export function firstPingMode(): FirstPingMode {
  return process.env.FIRSTPING_MODE === "personal" ? "personal" : "public";
}

export function personalMode() {
  return firstPingMode() === "personal";
}

// A stable, non-reversible owner key keeps the single private profile available
// across browsers without storing the profile under a visitor cookie.
export function personalOwner() {
  if (!personalMode()) throw new Error("Personal profile is disabled in public mode.");
  const secret = process.env.FIRSTPING_PERSONAL_KEY;
  if (process.env.VERCEL && !secret) throw new Error("FIRSTPING_PERSONAL_KEY is required in production.");
  return createHash("sha256").update(`firstping/personal-owner/${secret || "local-development"}`).digest("hex");
}
