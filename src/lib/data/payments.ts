import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { receiptPdf, statementPdf, type DocData } from "@/lib/pdf/documents";
import { todayISO } from "@/lib/utils";

const COMPANY = "id, logo_url, name, legal_name, tin, vrn, address, city, country, phone, email, website";
const CUSTOMER = "name, tin, vrn, address, city, email, phone";

/** A payment's receipt as a PDF (null when not found). */
export async function buildReceiptPdf(supabase: SupabaseClient, paymentId: string): Promise<{ pdf: ArrayBuffer; name: string } | null> {
  const { data: p } = await supabase.from("payments").select("*").eq("id", paymentId).maybeSingle();
  if (!p) return null;
  const pay = p as { customer_id: string; company_id: string; receipt_number: string | null; payment_date: string; amount: number; currency: string; method: string; reference: string | null; unallocated: number; status: string };
  const [{ data: customer }, { data: company }, { data: allocs }, { data: director }] = await Promise.all([
    supabase.from("customers").select(CUSTOMER).eq("id", pay.customer_id).maybeSingle(),
    supabase.from("companies").select(COMPANY).eq("id", pay.company_id).maybeSingle(),
    supabase.from("allocations").select("amount, invoice:documents!allocations_invoice_id_fkey(number)").eq("payment_id", paymentId).is("deleted_at", null),
    // The director's signature and the company seal (the receipt never names the user who recorded it).
    supabase.from("company_director").select("name, signature_image, seal_image").eq("company_id", pay.company_id).maybeSingle(),
  ]);
  const pdf = await receiptPdf(
    {
      company: company as DocData["company"],
      customer: customer as DocData["customer"],
      payment: pay,
      allocations: ((allocs ?? []) as unknown as { amount: number; invoice: { number: string | null } | null }[]).map((a) => ({ number: a.invoice?.number ?? null, amount: a.amount })),
      signer: director
        ? { name: (director as { name: string | null }).name, signature: (director as { signature_image: string | null }).signature_image, seal: (director as { seal_image: string | null }).seal_image }
        : null,
    },
    todayISO(),
  );
  return { pdf, name: `${pay.receipt_number ?? "receipt"}.pdf` };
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
