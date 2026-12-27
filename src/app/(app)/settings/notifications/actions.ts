"use server";

import { revalidatePath } from "next/cache";
import { rpc } from "@/lib/rpc";
import type { ActionResult } from "@/lib/actions";

/** Adds a user, or everyone with a role, to the people told about customer responses. */
export async function addWatcher(kind: "user" | "role", id: string): Promise<ActionResult<string>> {
  const res = await rpc<string>("add_response_watcher", kind === "user" ? { p_user: id, p_role: null } : { p_user: null, p_role: id });
  if (!res.ok) return res;
  revalidatePath("/settings/notifications");
  return res;
}

export async function removeWatcher(id: string): Promise<ActionResult> {
  const res = await rpc("remove_response_watcher", { p_id: id });
  if (!res.ok) return res;
  revalidatePath("/settings/notifications");
  return { ok: true, data: null };
}
