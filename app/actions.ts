"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { change, type Change } from "../lib/catalog";
import { database } from "../lib/store";
import { guest } from "./session";

export async function update(input: Change) {
  const owner = await guest(true);
  await change(database(owner), owner, input);
  if (input.action === "clear") (await cookies()).delete("fp-guest");
  revalidatePath("/");
}
