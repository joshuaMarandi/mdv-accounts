"use server";

import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import { friendly, type ActionResult } from "@/lib/actions";

/**
 * The customer accepts or rejects a quotation from the emailed link (no sign-in). The database checks the
 * token, refuses a second answer, needs a reason to reject, records it in the history, makes the draft
 * invoice on acceptance and emails the owner on rejection.
 */
export async function respondToQuotation(token: string, accept: boolean, reason: string, name: string): Promise<ActionResult<{ status: string }>> {
  if (!/^[0-9a-f]{64}$/i.test(token)) return { ok: false, error: "This link is not valid." };
  if (!accept && !reason.trim()) return { ok: false, error: "Please give the reason for rejecting." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_quotation", { p_token: token, p_accept: accept, p_reason: reason.trim() || null, p_name: name.trim() || null });
  if (error) return friendly(error);
  after(async () => {
    try {
      await dispatchOutbox(10);
    } catch (e) {
      console.error("[messages]", (e as Error).message);
    }
  });
  return { ok: true, data: { status: (data as { status: string }).status } };
}
