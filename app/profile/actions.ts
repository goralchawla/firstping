"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../lib/store";
import { preview, savePersonalProfile, personalProfile, type Settings } from "../../lib/alerts";
import { removeEmail, requestCode, unsubscribe, verifyCode } from "../../lib/email";
import { personalMode, personalOwner } from "../../lib/mode";

type Command =
  | { action: "preview" | "save"; settings: Settings }
  | { action: "verify" | "request"; value: string }
  | { action: "disconnect" | "remove" };

export async function manage(input: Command) {
  if (!personalMode()) throw new Error("Personal profile is disabled.");
  const db = database();
  const owner = personalOwner();
  try {
    if (input.action === "preview") return { preview: await preview(db, input.settings) };
    switch (input.action) {
      case "save":
        await savePersonalProfile(db, owner, { ...input.settings, instant: false, daily: true, email: true });
        break;
      case "remove":
        await db.prepare("DELETE FROM personal_profiles WHERE owner=?").run(owner);
        await removeEmail(db, owner);
        break;
      case "disconnect": await removeEmail(db, owner); break;
      case "request": await requestCode(db, owner, input.value); break;
      case "verify": await verifyCode(db, owner, input.value); break;
      default: throw new Error("Unknown profile action.");
    }
    revalidatePath("/", "layout");
    return { saved: true };
  } catch (error) {
    return { error: error instanceof Error && !("code" in error) && !(error instanceof TypeError)
      ? error.message : "Couldn’t update your profile. Please try again." };
  }
}

export async function optOut(token: string) {
  if (!personalMode()) throw new Error("Personal profile is disabled.");
  await unsubscribe(database(), token);
  revalidatePath("/", "layout");
}
