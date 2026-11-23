"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { rpc } from "@/lib/rpc";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import type { ActionResult } from "@/lib/actions";

/** Puts a failed message back in the queue and sends it now. */
export async function retryMessage(id: string): Promise<ActionResult> {
  const res = await rpc("retry_message", { p_id: id });
  if (!res.ok) return res;
  after(async () => {
    await dispatchOutbox(10).catch((e) => console.error("[messages]", (e as Error).message));
  });
  revalidatePath("/settings/messages");
  return { ok: true, data: null };
}
