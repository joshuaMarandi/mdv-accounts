"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { appUrl } from "@/lib/app-url";
import { loadDocData } from "@/lib/data/documents";
import { documentMessage, firstName, purposesOf } from "@/lib/messaging/templates";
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
/** An invoice's "Received" page for one recipient (no sign-in). */
const receivedUrl = (base: string, token: string | null | undefined) => (token ? `${base}/r/${token}` : null);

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

/** Who may receive a customer's document (or receipt) by email: the contacts set to get it. */
export type DocRecipient = { email: string; name: string | null; contact_id: string | null };

/**
 * Sends (quotation, invoice), issues (delivery note) or approves (credit note): the number is given, then
 * the email (with the PDF) goes only to the contacts set to receive this document, each with their own
 * Accept / Reject link on a quotation. An accepted quotation is never sent again; a rejected one is sent
 * again as its next revision (same number).
 */
export async function sendDocument(id: string, opts: { emails: string[]; phones: string[]; note?: string; reminder?: boolean }): Promise<ActionResult<{ number: string; queued: number }>> {
  const supabase = await createClient();
  const { data: current } = await supabase.from("documents").select("type, status, customer_id").eq("id", id).maybeSingle();
  const cur = current as { type: string; status: string; customer_id: string } | null;
  if (!cur) return { ok: false, error: "The document could not be read." };
  if (cur.type === "quotation" && cur.status === "accepted") return { ok: false, error: "This quotation is accepted. It is not sent again." };
  // Only the contacts set to receive this document (checked here, not only in the dialog).
  const allowed = await rpc<DocRecipient[]>("customer_recipients", { p_customer: cur.customer_id, p_kind: cur.type });
  if (!allowed.ok) return allowed;
  const byEmail = new Map((allowed.data ?? []).map((r) => [r.email.toLowerCase(), r]));
  const emails = [...new Set(opts.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const notAllowed = emails.filter((e) => !byEmail.has(e));
  if (notAllowed.length) return { ok: false, error: `${notAllowed.join(", ")} is not set to receive this document. Change it in the customer's contacts.` };
  if (cur.type === "quotation" && cur.status === "declined") {
    const revised = await rpc<number>("revise_quotation", { p_id: id });
    if (!revised.ok) return revised;
  }
  const issued = await rpc<{ number: string; status: string; public_token: string; action_token?: string | null; revision?: number }>("issue_document", { p_id: id });
  if (!issued.ok) return issued;
  const base = await appUrl();
  const data = await loadDocData(supabase, id, base);
  if (!data) return { ok: false, error: "The document could not be read." };
  const { data: cust } = await supabase.from("customers").select("language, kind").eq("id", cur.customer_id).maybeSingle();
  const lang = ((cust as { language?: string } | null)?.language as "en" | "sw") ?? "en";
  const personal = (cust as { kind?: string } | null)?.kind === "person";
  const answerable = data.document.type === "quotation" && data.document.status === "sent" && !!base;
  const receivable = data.document.type === "invoice" && ["sent", "partly_paid", "paid"].includes(data.document.status) && !!base;
  // "Dear William,": the contact's first name; a personal customer's own; else "Dear Customer,".
  const greetName = (r: DocRecipient | null) => (r?.contact_id ? firstName(r.name) : personal ? firstName(data.customer.name) : null);
  const message = (r: DocRecipient | null, respondUrl: string | null, received: string | null = null) =>
    documentMessage({
      lang,
      type: data.document.type,
      number: issued.data.number,
      customerName: data.customer.name,
      recipientName: r?.name ?? null,
      firstName: greetName(r),
      company: data.company.legal_name || data.company.name,
      purposes: purposesOf(data.document.subject),
      total: Number(data.document.total),
      balance: Number(data.document.balance),
      currency: data.document.currency,
      dueDate: data.document.due_date,
      validUntil: data.document.valid_until,
      url: data.publicUrl ?? null,
      note: opts.note?.trim() || undefined,
      reminder: opts.reminder,
      respondUrl,
      receivedUrl: received,
      revision: Number(issued.data.revision ?? data.document.revision ?? 1),
    });
  let queued = 0;
  for (const email of emails) {
    const r = byEmail.get(email)!;
    // Each recipient of a quotation gets their own Accept / Reject link, so the answer carries their name.
    let respondUrl: string | null = null;
    if (answerable) {
      const token = await rpc<string>("quotation_recipient", { p_document: id, p_email: email, p_name: r.name, p_contact: r.contact_id });
      if (!token.ok) return token;
      respondUrl = actionUrl(base!, token.data);
    }
    // Each recipient of an invoice gets their own "Received" link.
    let received: string | null = null;
    if (receivable) {
      const token = await rpc<string>("invoice_recipient", { p_document: id, p_email: email, p_name: r.name, p_contact: r.contact_id });
      if (!token.ok) return token;
      received = receivedUrl(base!, token.data);
    }
    const msg = message(r, respondUrl, received);
    const q = await rpc("queue_message", { p_document: id, p_channel: "email", p_recipient: email, p_template: opts.reminder ? "document_reminder" : "document", p_subject: msg.subject, p_body: msg.text, p_data: { html: msg.html } });
    if (!q.ok) return q;
    queued++;
  }
  const sms = message(null, null).sms;
  for (const raw of [...new Set(opts.phones.filter(Boolean))]) {
    const phone = normalizePhone(raw);
    if (!phone) return { ok: false, error: `Not a valid phone number: ${raw}` };
    const q = await rpc("queue_message", { p_document: id, p_channel: "sms", p_recipient: phone, p_template: "document_sms", p_subject: null, p_body: sms, p_data: {} });
    if (!q.ok) return q;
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
