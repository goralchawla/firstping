import { randomBytes, createHash } from "node:crypto";
import { cookies } from "next/headers";

// Only the browser holds the key to this guest's records.
export async function guest(create = false) {
  const jar = await cookies();
  let key = jar.get("fp-guest")?.value;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) {
    if (!create) return "";
    key = randomBytes(32).toString("hex");
    jar.set("fp-guest", key, {
      httpOnly: true, sameSite: "lax", path: "/", maxAge: 365 * 86400,
      secure: process.env.NODE_ENV === "production",
    });
  }
  return createHash("sha256").update(key).digest("hex");
}
