import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { receiptPdf, statementPdf, type DocData, type ReceiptData } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

const COMPANY = "id, logo_url, name, legal_name, tin, vrn, address, po_box, city, country, phone, email, website";
const CUSTOMER = "name, tin, vrn, address, city, email, phone";

type ReceiptLineRow = { invoice_id: string; number: string | null; public_token: string | null; amount: number; outstanding: number };

/** Each paid invoice's line on the receipt, with its public link when it has one (no sign-in). */
function receiptLines(rows: ReceiptLineRow[], base: string | null): ReceiptData["lines"] {
  return rows.map((r) => ({ number: r.number, amount: Number(r.amount), outstanding: Number(r.outstanding), url: r.public_token && base ? `${base}/p/${r.public_token}` : null }));
}

/** Everything a receipt prints, read with the caller's own client (row security applies). */
export async function loadReceipt(supabase: SupabaseClient, paymentId: string, base: string | null): Promise<ReceiptData | null> {
  const { data: p } = await supabase.from("payments").select("*").eq("id", paymentId).maybeSingle();
  if (!p) return null;
  const pay = p as ReceiptData["payment"] & { customer_id: string; company_id: string; public_token: string | null };
  const [{ data: customer }, { data: company }, { data: lines }, { data: director }] = await Promise.all([
    supabase.from("customers").select(CUSTOMER).eq("id", pay.customer_id).maybeSingle(),
    supabase.from("companies").select(COMPANY).eq("id", pay.company_id).maybeSingle(),
    // What this payment put on each invoice and what was still owed after it.
    supabase.rpc("receipt_lines", { p_payment: paymentId }),
    // The director's signature and the company seal (the receipt never names the user who recorded it).
    supabase.from("company_director").select("name, signature_image, seal_image").eq("company_id", pay.company_id).maybeSingle(),
  ]);
  const dir = director as { name: string | null; signature_image: string | null; seal_image: string | null } | null;
  return {
    company: company as DocData["company"],
    customer: customer as DocData["customer"],
    payment: pay,
    lines: receiptLines((lines ?? []) as ReceiptLineRow[], base),
    signer: dir ? { name: dir.name, signature: dir.signature_image, seal: dir.seal_image } : null,
    publicUrl: pay.public_token && base ? `${base}/rc/${pay.public_token}` : null,
  };
}

/** The receipt from its public link (no sign-in), in the same shape. */
export function receiptFromPublic(r: Record<string, unknown>, base: string | null, token: string): ReceiptData {
  const signer = r.signer as { name: string | null; signature: string | null; seal?: string | null } | null;
  return {
    company: r.company as DocData["company"],
    customer: r.customer as DocData["customer"],
    payment: r.payment as ReceiptData["payment"],
    lines: receiptLines((r.lines ?? []) as ReceiptLineRow[], base),
    signer: signer ?? null,
    publicUrl: base ? `${base}/rc/${token}` : null,
  };
}

/** A payment's receipt as a PDF (null when not found). */
export async function buildReceiptPdf(supabase: SupabaseClient, paymentId: string, base: string | null): Promise<{ pdf: ArrayBuffer; name: string } | null> {
  const data = await loadReceipt(supabase, paymentId, base);
  if (!data) return null;
  return { pdf: await receiptPdf(data, todayISO()), name: `${data.payment.receipt_number ?? "receipt"}.pdf` };
}

export type StatementRow = { entry_date: string; kind: string; number: string | null; description: string; debit: number | null; credit: number | null; balance: number; ref_id: string | null };

/** A statement as a PDF from rows already worked out (by the user's own query or carried in a message). */
export async function buildStatementPdf(supabase: SupabaseClient, companyId: string | null, customerId: string, from: string, to: string, rows: StatementRow[]) {
  const [{ data: customer }, { data: company }] = await Promise.all([
    supabase.from("customers").select(`${CUSTOMER}, currency`).eq("id", customerId).maybeSingle(),
    companyId ? supabase.from("companies").select(COMPANY).eq("id", companyId).maybeSingle() : supabase.from("companies").select(COMPANY).maybeSingle(),
  ]);
  const pdf = await statementPdf({ company: company as DocData["company"], customer: customer as DocData["customer"] & { currency: string }, from, to, rows }, todayISO());
  return { pdf, name: `statement-${((customer as { name?: string } | null)?.name ?? "customer").replace(/[^\w]+/g, "-").toLowerCase()}-${from}-${to}.pdf` };
}
