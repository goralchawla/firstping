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
    if (input.action === "preview") return { preview: preview(db, input.settings) };
    const owner = await guest(true);
    switch (input.action) {
      case "subscribe":
        saveSubscription(db, owner, input.settings);
        break;
      case "pause":
      case "resume": {
        const current = subscription(db, owner);
        if (!current) throw new Error("Set up an alert first.");
        saveSubscription(db, owner, current.settings, input.action === "resume");
        break;
      }
      case "read":
        db.prepare("UPDATE batches SET seen=1 WHERE owner=?").run(owner);
        break;
      case "remove":
        db.prepare("DELETE FROM subscriptions WHERE owner=?").run(owner);
        removeEmail(db, owner);
        break;
      case "disconnect": removeEmail(db, owner); break;
      case "request": await requestCode(db, owner, input.value); break;
      case "verify": verifyCode(db, owner, input.value); break;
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
  unsubscribe(database(), token);
  revalidatePath("/", "layout");
}
