"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { receiptMessage, statementMessage } from "@/lib/messaging/templates";
import { appUrl } from "@/lib/app-url";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import type { ActionResult } from "@/lib/actions";
import { getSession } from "@/lib/auth/session";
import { checkProof, storeAttachment } from "@/lib/attachments";

export type PaymentInput = { customer_id: string; project_id?: string | null; payment_date: string; amount: number; currency: string; fx_rate: number; method: string; reference?: string; account_id?: string | null; notes?: string };

const refresh = (id?: string) => {
  revalidatePath("/payments");
  if (id) revalidatePath(`/payments/${id}`);
  revalidatePath("/sales/invoices");
  revalidatePath("/dashboard");
  revalidatePath("/customers");
  revalidatePath("/funds");
  revalidatePath("/reports", "layout");
};

function sendSoon() {
  after(async () => {
    await dispatchOutbox(25).catch((e) => console.error("[messages]", (e as Error).message));
  });
}

/**
 * Emails the receipt of a confirmed payment (with the PDF) to the customer's contacts set to get
 * payment receipts. Given addresses are kept only when they are among those contacts; with none
 * given, every such contact gets it.
 */
async function queueReceipt(paymentId: string, emails?: string[]): Promise<ActionResult<number>> {
  const supabase = await createClient();
  const { data: p } = await supabase.from("payments").select("customer_id, receipt_number, amount, currency, payment_date, status, reference, unallocated, customer:customers(name, language), company_id").eq("id", paymentId).maybeSingle();
  const pay = p as unknown as { customer_id: string; receipt_number: string | null; amount: number; currency: string; payment_date: string; status: string; reference: string | null; unallocated: number; customer: { name: string; language: string } | null } | null;
  if (!pay || pay.status !== "confirmed" || !pay.receipt_number) return { ok: false, error: "Only a confirmed payment has a receipt." };
  const allowed = await rpc<{ email: string }[]>("customer_recipients", { p_customer: pay.customer_id, p_kind: "receipt" });
  if (!allowed.ok) return allowed;
  const ok = new Set((allowed.data ?? []).map((r) => r.email.trim().toLowerCase()));
  const wanted = emails ? emails.map((e) => e.trim().toLowerCase()).filter((e) => ok.has(e)) : [...ok];
  if (!wanted.length) return { ok: false, error: "No contact of this customer is set to get payment receipts. Set it in the customer's contacts." };
  const { data: co } = await supabase.from("companies").select("name, legal_name").maybeSingle();
  const company = (co as { name: string; legal_name: string | null } | null)?.legal_name || (co as { name: string } | null)?.name || "MDV";
  // The paid invoices, each a link to its public page, with what was still owed after this payment.
  const lines = await rpc<{ number: string | null; public_token: string | null; amount: number; outstanding: number }[]>("receipt_lines", { p_payment: paymentId });
  const base = await appUrl();
  const msg = receiptMessage({
    lang: (pay.customer?.language as "en" | "sw") ?? "en",
    receipt: pay.receipt_number,
    customerName: pay.customer?.name ?? "",
    company,
    amount: Number(pay.amount),
    currency: pay.currency,
    date: pay.payment_date,
    reference: pay.reference,
    lines: (lines.ok ? (lines.data ?? []) : []).map((l) => ({ number: l.number, amount: Number(l.amount), outstanding: Number(l.outstanding), url: l.public_token ? `${base}/p/${l.public_token}` : null })),
    credit: Number(pay.unallocated),
  });
  let n = 0;
  for (const email of [...new Set(wanted)]) {
    const r = await rpc("queue_message", { p_document: null, p_channel: "email", p_recipient: email, p_template: "receipt", p_subject: msg.subject, p_body: msg.text, p_data: { html: msg.html }, p_payment: paymentId });
    if (!r.ok) return r;
    n++;
  }
  if (n) sendSoon();
  return { ok: true, data: n };
}

/** Records a payment, allocates it (given amounts, or the oldest invoices), confirms it, emails the receipt. */
/**
 * Records money received with its proof of payment (required). The database then updates everything
 * that depends on it on its own: invoice paid amount, balance and status (Partially paid, Fully paid),
 * the project's income and funds, the customer's balance and the reports.
 */
export async function recordPayment(p: PaymentInput, allocations: { invoice_id: string; amount: number }[] | null, confirm: boolean, sendReceipt: boolean, proof: FormData): Promise<ActionResult<{ id: string; warning?: string }>> {
  const session = await getSession();
  if (!session?.company || !session.can("payments.received", "create")) return { ok: false, error: "You do not have permission to do that." };
  const file = checkProof(proof.get("proof"));
  if (!file.ok) return file;
  // Into account is required: an active payment account of this company.
  if (!p.account_id) return { ok: false, error: "Choose the account the money went into." };
  const { data: acc } = await (await createClient()).from("money_accounts").select("id").eq("id", p.account_id).eq("active", true).is("deleted_at", null).maybeSingle();
  if (!acc) return { ok: false, error: "Choose an active account the money went into." };
  const res = await rpc<string>("record_payment", { p, p_allocations: allocations && allocations.length ? allocations : null, p_confirm: confirm });
  if (!res.ok) return res;
  const stored = await storeAttachment({ companyId: session.company.id, table: "payments", rowId: res.data, label: "Proof of payment", file: file.file, userId: session.userId });
  if (!stored.ok) {
    refresh(res.data);
    return { ok: true, data: { id: res.data, warning: `The payment is recorded, but the proof could not be stored (${stored.error}). Add it on the payment.` } };
  }
  if (confirm && sendReceipt) {
    const q = await queueReceipt(res.data);
    if (!q.ok) {
      refresh(res.data);
      return { ok: true, data: { id: res.data, warning: `The payment is recorded, but the receipt was not sent: ${q.error}` } };
    }
  }
  refresh(res.data);
  return { ok: true, data: { id: res.data } };
}

export async function confirmPayment(id: string, sendReceipt: boolean): Promise<ActionResult<{ receipt: string }>> {
  const res = await rpc<{ receipt_number: string }>("confirm_payment", { p_id: id });
  if (!res.ok) return res;
  if (sendReceipt) await queueReceipt(id);
  refresh(id);
  return { ok: true, data: { receipt: res.data.receipt_number } };
}

export async function rejectPayment(id: string, reason: string): Promise<ActionResult> {
  const res = await rpc("reject_payment", { p_id: id, p_reason: reason });
  if (!res.ok) return res;
  refresh(id);
  return { ok: true, data: null };
}

export async function allocatePayment(id: string, allocations: { invoice_id: string; amount: number }[] | null): Promise<ActionResult<number>> {
  const res = await rpc<number>("allocate_payment", { p_payment: id, p_allocations: allocations });
  if (!res.ok) return res;
  refresh(id);
  return res;
}

export async function removeAllocation(allocationId: string, paymentId: string): Promise<ActionResult> {
  const res = await rpc("remove_allocation", { p_id: allocationId });
  if (!res.ok) return res;
  refresh(paymentId);
  return { ok: true, data: null };
}

export async function sendReceipt(id: string, emails: string[]): Promise<ActionResult<number>> {
  return queueReceipt(id, emails);
}

/** Emails a customer's statement (PDF) for the dates shown. */
export async function sendStatement(customerId: string, from: string, to: string, emails: string[]): Promise<ActionResult<number>> {
  const supabase = await createClient();
  const [{ data: rows, error }, { data: c }, { data: co }] = await Promise.all([
    supabase.rpc("customer_statement", { p_customer: customerId, p_from: from, p_to: to }),
    supabase.from("customers").select("name, language, currency").eq("id", customerId).maybeSingle(),
    supabase.from("companies").select("name, legal_name").maybeSingle(),
  ]);
  if (error) return { ok: false, error: error.message };
  const list = (rows ?? []) as { balance: number }[];
  const cust = c as { name: string; language: string; currency: string } | null;
  const company = (co as { name: string; legal_name: string | null } | null)?.legal_name || (co as { name: string } | null)?.name || "MDV";
  const msg = statementMessage({ lang: (cust?.language as "en" | "sw") ?? "en", customerName: cust?.name ?? "", company, balance: Number(list[list.length - 1]?.balance ?? 0), currency: cust?.currency ?? "TZS", from, to });
  let n = 0;
  for (const email of [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]) {
    const r = await rpc("queue_message", { p_document: null, p_channel: "email", p_recipient: email, p_template: "statement", p_subject: msg.subject, p_body: msg.text, p_data: { html: msg.html, customer_id: customerId, from, to, rows: list } });
    if (!r.ok) return r;
    n++;
  }
  if (n) sendSoon();
  return { ok: true, data: n };
}

/** Adds proof of payment to a payment already recorded (for example one that came from an app). */
export async function addPaymentProof(id: string, proof: FormData): Promise<ActionResult> {
  const session = await getSession();
  if (!session?.company || !session.can("payments.received", "create")) return { ok: false, error: "You do not have permission to do that." };
  const file = checkProof(proof.get("proof"));
  if (!file.ok) return file;
  const supabase = await createClient();
  const { data: pay } = await supabase.from("payments").select("id").eq("id", id).maybeSingle();
  if (!pay) return { ok: false, error: "Payment not found." };
  const stored = await storeAttachment({ companyId: session.company.id, table: "payments", rowId: id, label: "Proof of payment", file: file.file, userId: session.userId });
  if (!stored.ok) return { ok: false, error: `The proof could not be stored: ${stored.error}` };
  refresh(id);
  return { ok: true, data: null };
}
