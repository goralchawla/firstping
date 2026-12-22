"use server";

import { revalidatePath } from "next/cache";
import { database } from "../../lib/store";
import { preview, saveSubscription, subscription, type Settings } from "../../lib/alerts";
import { removeEmail, requestCode, unsubscribe, verifyCode } from "../../lib/email";
import { guest } from "../session";

type Command =
  | { action: "preview" | "subscribe"; settings: Settings }
  | { action: "verify" | "request"; value: string }
  | { action: "disconnect" | "pause" | "resume" | "remove" | "read" };

export async function manage(input: Command) {
  const db = database();
  try {
    if (input.action === "preview") return { preview: await preview(db, input.settings) };
    const owner = await guest(true);
    switch (input.action) {
      case "subscribe":
        await saveSubscription(db, owner, input.settings);
        break;
      case "pause":
      case "resume": {
        const current = await subscription(db, owner);
        if (!current) throw new Error("Set up an alert first.");
        await saveSubscription(db, owner, current.settings, input.action === "resume");
        break;
      }
      case "read":
        await db.prepare("UPDATE batches SET seen=1 WHERE owner=?").run(owner);
        break;
      case "remove":
        await db.prepare("DELETE FROM subscriptions WHERE owner=?").run(owner);
        await removeEmail(db, owner);
        break;
      case "disconnect": await removeEmail(db, owner); break;
      case "request": await requestCode(db, owner, input.value); break;
      case "verify": await verifyCode(db, owner, input.value); break;
      default: throw new Error("Unknown alert action.");
    }
    revalidatePath("/", "layout");
    return { saved: true };
  } catch (error) {
    return { error: error instanceof Error && !("code" in error) && !(error instanceof TypeError)
      ? error.message : "Couldn’t update alerts. Please try again." };
  }
}

export async function optOut(token: string) {
  await unsubscribe(database(), token);
  revalidatePath("/", "layout");
}
