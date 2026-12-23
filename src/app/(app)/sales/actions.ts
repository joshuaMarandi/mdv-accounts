"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { appUrl } from "@/lib/app-url";
import { loadDocData } from "@/lib/data/documents";
import { documentMessage } from "@/lib/messaging/templates";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import { normalizePhone } from "@/lib/sms/kilakona";
import type { ActionResult } from "@/lib/actions";
import { slugFor } from "@/lib/sales";

export type LineInput = { product_id?: string | null; source_line_id?: string | null; description: string; quantity: number | string; unit: string; unit_price: number | string; discount_pct: number | string; vat_rate: number | string };
export type DocInput = {
  type: string;
  customer_id: string;
  project_id?: string | null;
  issue_date?: string;
  due_date?: string | null;
  valid_until?: string | null;
  currency?: string;
  fx_rate?: number | string;
  prices_include_vat?: boolean;
  /** The discount on the whole document, a percentage (0 to 100). */
  discount_pct?: number | string;
  reference?: string | null;
  subject?: string | null;
  notes?: string | null;
  terms?: string | null;
  internal_note?: string | null;
  credit_reason?: string | null;
  source_document_id?: string | null;
};

const refresh = (type: string, id?: string) => {
  revalidatePath(`/sales/${slugFor(type)}`);
  if (id) revalidatePath(`/sales/${slugFor(type)}/${id}`);
  revalidatePath("/dashboard");
};

const actionUrl = (base: string, token: string | null | undefined) => (token ? `${base}/q/${token}` : null);

/** Sends the outbox right after the response, so the customer gets the email within seconds. */
function sendSoon() {
  after(async () => {
    try {
      await dispatchOutbox(25);
    } catch (e) {
      console.error("[messages]", (e as Error).message);
    }
  });
}

export async function saveDocument(id: string | null, doc: DocInput, lines: LineInput[]): Promise<ActionResult<{ id: string }>> {
  const res = await rpc<string>("save_document", { p_id: id, p_doc: doc, p_lines: lines });
  if (!res.ok) return res;
  // A new quotation is announced to the office mailbox (queued by the database): send it now.
  if (!id && doc.type === "quotation") sendSoon();
  refresh(doc.type, res.data);
  return { ok: true, data: { id: res.data } };
}

/**
 * Sends (quotation, invoice), issues (delivery note) or approves (credit note): the number is given,
 * then the email (with the PDF) and the SMS go to the recipients chosen.
 */
export async function sendDocument(id: string, opts: { emails: string[]; phones: string[]; note?: string; reminder?: boolean }): Promise<ActionResult<{ number: string; queued: number }>> {
  const issued = await rpc<{ number: string; status: string; public_token: string; action_token?: string | null; revision?: number }>("issue_document", { p_id: id });
  if (!issued.ok) return issued;
  const supabase = await createClient();
  const base = await appUrl();
  const data = await loadDocData(supabase, id, base);
  if (!data) return { ok: false, error: "The document could not be read." };
  const { data: cust } = await supabase.from("customers").select("language").eq("id", (data.raw as { customer_id: string }).customer_id).maybeSingle();
  const msg = documentMessage({
    lang: ((cust as { language?: string } | null)?.language as "en" | "sw") ?? "en",
    type: data.document.type,
    number: issued.data.number,
    customerName: data.customer.name,
    company: data.company.legal_name || data.company.name,
    total: Number(data.document.total),
    balance: Number(data.document.balance),
    currency: data.document.currency,
    dueDate: data.document.due_date,
    validUntil: data.document.valid_until,
    url: data.publicUrl ?? null,
    note: opts.note?.trim() || undefined,
    reminder: opts.reminder,
    // A quotation carries Accept and Reject buttons (its own token, no sign-in).
    respondUrl: data.document.type === "quotation" && data.document.status === "sent" && base ? actionUrl(base, issued.data.action_token ?? (data.raw as { action_token?: string | null }).action_token) : null,
    revision: Number(issued.data.revision ?? data.document.revision ?? 1),
  });
  let queued = 0;
  for (const email of [...new Set(opts.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]) {
    const r = await rpc("queue_message", { p_document: id, p_channel: "email", p_recipient: email, p_template: opts.reminder ? "document_reminder" : "document", p_subject: msg.subject, p_body: msg.text, p_data: { html: msg.html } });
    if (!r.ok) return r;
    queued++;
  }
  for (const raw of [...new Set(opts.phones.filter(Boolean))]) {
    const phone = normalizePhone(raw);
    if (!phone) return { ok: false, error: `Not a valid phone number: ${raw}` };
    const r = await rpc("queue_message", { p_document: id, p_channel: "sms", p_recipient: phone, p_template: "document_sms", p_subject: null, p_body: msg.sms, p_data: {} });
    if (!r.ok) return r;
    queued++;
  }
  if (queued) sendSoon();
  refresh(data.document.type, id);
  return { ok: true, data: { number: issued.data.number, queued } };
}

export async function markDocument(id: string, type: string, status: string, detail: Record<string, unknown> = {}): Promise<ActionResult> {
  const res = await rpc("mark_document", { p_id: id, p_status: status, p_detail: detail });
  if (!res.ok) return res;
  refresh(type, id);
  return { ok: true, data: null };
}

/** A declined quotation goes back to a draft as the next revision, with the same number. */
export async function reviseQuotation(id: string): Promise<ActionResult<number>> {
  const res = await rpc<number>("revise_quotation", { p_id: id });
  if (!res.ok) return res;
  refresh("quotation", id);
  return res;
}

export async function voidDocument(id: string, type: string, reason: string): Promise<ActionResult> {
  const res = await rpc("void_document", { p_id: id, p_reason: reason });
  if (!res.ok) return res;
  refresh(type, id);
  return { ok: true, data: null };
}

export async function convertDocument(id: string, toType: string, lineIds: string[] | null = null): Promise<ActionResult<{ id: string; href: string }>> {
  const res = await rpc<string>("convert_document", { p_id: id, p_type: toType, p_lines: lineIds });
  if (!res.ok) return res;
  revalidatePath(`/sales/${slugFor(toType)}`);
  return { ok: true, data: { id: res.data, href: `/sales/${slugFor(toType)}/${res.data}?edit=1` } };
}

export async function deleteDraft(id: string, type: string): Promise<ActionResult> {
  const res = await rpc("soft_delete", { p_table: "documents", p_id: id });
  if (!res.ok) return res;
  refresh(type);
  return { ok: true, data: null };
}

export async function revokeLink(id: string, type: string): Promise<ActionResult> {
  const res = await rpc("revoke_public_link", { p_id: id });
  if (!res.ok) return res;
  refresh(type, id);
  return { ok: true, data: null };
}

export async function writeOff(id: string, amount: number, reason: string): Promise<ActionResult<{ id: string }>> {
  const res = await rpc<string>("write_off_invoice", { p_invoice: id, p_amount: amount, p_reason: reason });
  if (!res.ok) return res;
  refresh("invoice", id);
  refresh("credit_note");
  return { ok: true, data: { id: res.data } };
}
