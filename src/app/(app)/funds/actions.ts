"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { friendly, type ActionResult } from "@/lib/actions";

const refresh = (...paths: string[]) => {
  for (const p of [...paths, "/funds", "/dashboard"]) revalidatePath(p);
};
const blank = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

// ---------------------------------------------------------------- accounts and transfers
const accountSchema = z.object({
  name: z.string().trim().min(2, "Enter the account name"),
  kind: z.enum(["bank", "mobile_money", "cash"]),
  bank_name: z.string().optional(),
  number: z.string().optional(),
  currency: z.enum(["TZS", "USD"]),
  opening_balance: z.coerce.number(),
  opening_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  project_id: z.string().uuid().nullable().optional(),
  active: z.boolean(),
});
export type AccountValues = z.input<typeof accountSchema>;

export async function saveAccount(id: string | null, values: AccountValues): Promise<ActionResult> {
  const parsed = accountSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  const row = { ...v, bank_name: blank(v.bank_name), number: blank(v.number), project_id: v.project_id || null };
  const supabase = await createClient();
  const { data, error } = id ? await supabase.from("money_accounts").update(row).eq("id", id).select("id") : await supabase.from("money_accounts").insert(row).select("id");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to change accounts." };
  refresh("/funds/accounts");
  return { ok: true, data: null };
}

export async function saveTransfer(values: { from_account_id: string; to_account_id: string; transfer_date: string; amount: number; reference?: string; notes?: string }): Promise<ActionResult> {
  if (values.from_account_id === values.to_account_id) return { ok: false, error: "Choose two different accounts." };
  if (!(values.amount > 0)) return { ok: false, error: "Enter the amount." };
  const supabase = await createClient();
  const { error } = await supabase.from("transfers").insert({ ...values, reference: blank(values.reference), notes: blank(values.notes) });
  if (error) return friendly(error);
  refresh("/funds/accounts");
  return { ok: true, data: null };
}

// ---------------------------------------------------------------- expenses
const expenseSchema = z.object({
  project_id: z.string().uuid({ message: "Choose the project" }),
  category_id: z.string().uuid().nullable().optional(),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  supplier: z.string().optional(),
  description: z.string().trim().min(2, "Describe the expense"),
  amount: z.coerce.number().positive("Enter the amount"),
  vat_amount: z.coerce.number().min(0),
  currency: z.enum(["TZS", "USD"]),
  fx_rate: z.coerce.number().positive(),
  method: z.string(),
  account_id: z.string().uuid().nullable().optional(),
  reference: z.string().optional(),
  repeat_monthly: z.boolean(),
});
export type ExpenseValues = z.input<typeof expenseSchema>;

export async function saveExpense(id: string | null, values: ExpenseValues): Promise<ActionResult<{ status: string }>> {
  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  if (v.vat_amount > v.amount) return { ok: false, error: "VAT cannot be more than the amount." };
  const row = { ...v, supplier: blank(v.supplier), reference: blank(v.reference), category_id: v.category_id || null, account_id: v.account_id || null };
  const supabase = await createClient();
  const { data, error } = id ? await supabase.from("expenses").update(row).eq("id", id).select("status") : await supabase.from("expenses").insert(row).select("status");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to change this expense." };
  refresh("/funds/expenses", "/funds/accounts");
  return { ok: true, data: { status: (data[0] as { status: string }).status } };
}

export async function decideExpense(id: string, approve: boolean, reason?: string): Promise<ActionResult> {
  const res = await rpc("decide_expense", { p_id: id, p_approve: approve, p_reason: reason ?? null });
  if (!res.ok) return res;
  refresh("/funds/expenses", "/funds/accounts");
  return { ok: true, data: null };
}

export async function deleteRecord(table: "expenses" | "transfers" | "budgets" | "fund_requests" | "money_accounts", id: string): Promise<ActionResult> {
  const res = await rpc("soft_delete", { p_table: table, p_id: id });
  if (!res.ok) return res;
  refresh("/funds/expenses", "/funds/accounts", "/funds/budgets", "/funds/requests");
  return { ok: true, data: null };
}

// ---------------------------------------------------------------- fund requests
/**
 * A request for money. The database checks the project's balance: when it is short, a source project is
 * required (holding enough) and the request waits for the CEO (status awaiting_ceo); otherwise it goes
 * to the finance manager. Returns the status it got.
 */
export async function saveFundRequest(values: { project_id: string; category_id?: string | null; purpose: string; amount: number; needed_by?: string | null; source_project_id?: string | null }): Promise<ActionResult<string>> {
  if (!values.purpose.trim()) return { ok: false, error: "Say what the money is for." };
  if (!(values.amount > 0)) return { ok: false, error: "Enter the amount." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_requests")
    .insert({ ...values, purpose: values.purpose.trim(), category_id: values.category_id || null, needed_by: values.needed_by || null, source_project_id: values.source_project_id || null })
    .select("status")
    .single();
  if (error) return friendly(error);
  refresh("/funds/requests");
  return { ok: true, data: (data as { status: string }).status };
}

export async function decideFundRequest(id: string, approve: boolean, reason?: string): Promise<ActionResult<string>> {
  const res = await rpc<string>("decide_fund_request", { p_id: id, p_approve: approve, p_reason: reason ?? null });
  if (!res.ok) return res;
  refresh("/funds/requests", "/reports", "/settings/projects");
  return res;
}

export async function payFundRequest(id: string, accountId: string | null, method: string, reference: string): Promise<ActionResult> {
  const res = await rpc("pay_fund_request", { p_id: id, p_account: accountId, p_method: method, p_reference: reference || null });
  if (!res.ok) return res;
  refresh("/funds/requests", "/funds/expenses", "/funds/accounts");
  return { ok: true, data: null };
}

// ---------------------------------------------------------------- budgets
export async function saveBudget(values: { project_id: string; year: number; category_id: string | null; amount: number; notes?: string }): Promise<ActionResult> {
  const supabase = await createClient();
  const base = supabase.from("budgets").select("id").eq("project_id", values.project_id).eq("year", values.year).is("deleted_at", null);
  const { data: existing } = await (values.category_id ? base.eq("category_id", values.category_id) : base.is("category_id", null)).maybeSingle();
  const row = { ...values, notes: blank(values.notes) };
  const { error } = existing ? await supabase.from("budgets").update(row).eq("id", (existing as { id: string }).id) : await supabase.from("budgets").insert(row);
  if (error) return friendly(error);
  refresh("/funds/budgets");
  return { ok: true, data: null };
}

// ---------------------------------------------------------------- reconciliation
export type StatementLineInput = { line_date: string; description: string; reference: string; amount: number };

/** Imports statement lines (duplicates already imported are skipped) and suggests matches. */
export async function importStatement(accountId: string, lines: StatementLineInput[]): Promise<ActionResult<{ added: number; skipped: number; suggested: number }>> {
  const supabase = await createClient();
  const batch = crypto.randomUUID();
  let added = 0;
  let skipped = 0;
  for (const l of lines) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.line_date) || !l.amount) {
      skipped++;
      continue;
    }
    const { error } = await supabase.from("bank_statement_lines").insert({ account_id: accountId, import_batch: batch, line_date: l.line_date, description: blank(l.description), reference: blank(l.reference), amount: l.amount });
    if (error) {
      if (error.code === "23505") {
        skipped++;
        continue;
      }
      return friendly(error);
    }
    added++;
  }
  const s = await rpc<number>("suggest_statement_matches", { p_account: accountId });
  revalidatePath("/funds/reconcile");
  return { ok: true, data: { added, skipped, suggested: s.ok ? s.data : 0 } };
}

export async function suggestMatches(accountId: string): Promise<ActionResult<number>> {
  const res = await rpc<number>("suggest_statement_matches", { p_account: accountId });
  revalidatePath("/funds/reconcile");
  return res;
}

/** Confirm a suggested match, ignore a line, or put it back to unmatched. */
export async function setLineStatus(id: string, status: "matched" | "ignored" | "unmatched"): Promise<ActionResult> {
  const supabase = await createClient();
  const patch = status === "unmatched" ? { status, matched_type: null, matched_id: null } : { status };
  const { data, error } = await supabase.from("bank_statement_lines").update(patch).eq("id", id).select("id");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to reconcile." };
  revalidatePath("/funds/reconcile");
  return { ok: true, data: null };
}
