"use server";

import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import { friendly, type ActionResult } from "@/lib/actions";

/**
 * The customer confirms they received an invoice, from the emailed link (no sign-in). The database checks
 * the token, records it once in the history (a second click is told it was already confirmed) and emails
 * the responsible people.
 */
export async function confirmReceipt(token: string, name: string): Promise<ActionResult<null>> {
  if (!/^[0-9a-f]{64}$/i.test(token)) return { ok: false, error: "This link is not valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_invoice_receipt", { p_token: token, p_name: name.trim() || null });
  if (error) {
    if (error.hint === "already_received") return { ok: false, error: "Receipt of this invoice was already confirmed. Thank you." };
    return friendly(error);
  }
  after(async () => {
    try {
      await dispatchOutbox(10);
    } catch (e) {
      console.error("[messages]", (e as Error).message);
    }
  });
  return { ok: true, data: null };
}
