import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { HeaderDates } from "@/components/shell/header-tools";
import { ExpenseDialog, PendingExpenses } from "@/components/funds/expense-dialog";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rangeFromParams } from "@/lib/date-range";
import { METHODS, money } from "@/lib/sales";

type Row = { id: string; expense_date: string; supplier: string | null; description: string; amount: number; vat_amount: number; currency: string; amount_tzs: number; method: string; status: string; reference: string | null; repeat_monthly: boolean; created_by: string; category: { name: string } | null; project: { code: string } | null; account: { name: string } | null };

/** Money paid out, by project and category; this month unless other dates are chosen. */
export default async function ExpensesPage({ searchParams }: PageProps<"/funds/expenses">) {
  const session = await requirePermission("funds.expenses", "view");
  const sp = await searchParams;
  const range = rangeFromParams(sp, { defaultMonth: true });
  const supabase = await createClient();
  let q = supabase
    .from("expenses")
    .select("id, expense_date, supplier, description, amount, vat_amount, currency, amount_tzs, method, status, reference, repeat_monthly, created_by, category:expense_categories(name), project:projects(code), account:money_accounts(name)")
    .is("deleted_at", null)
    .order("expense_date", { ascending: false })
    .limit(3000);
  if (range) q = q.gte("expense_date", range.from).lte("expense_date", range.to);
  const [{ data }, { data: pending }, { data: cats }, { data: accounts }, { data: people }] = await Promise.all([
    q,
    supabase.from("expenses").select("id, expense_date, description, supplier, amount, currency, created_by, project:projects(code)").eq("status", "pending_approval").is("deleted_at", null).order("expense_date"),
    supabase.from("expense_categories").select("id, name").is("deleted_at", null).eq("active", true).order("name"),
    supabase.from("money_accounts").select("id, name, currency").is("deleted_at", null).eq("active", true).order("name"),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, method_label: METHODS[r.method] ?? r.method, repeats: r.repeat_monthly ? "Monthly" : "" }));
  const approved = rows.filter((r) => r.status === "approved");
  const byCat = new Map<string, number>();
  for (const r of approved) byCat.set(r.category?.name ?? "Uncategorised", (byCat.get(r.category?.name ?? "Uncategorised") ?? 0) + Number(r.amount_tzs));
  const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
  return (
    <>
      <HeaderDates first="month" defaultMonth />
      <PageHeader title="Expenses" description="Money paid out. Above the approval limit an expense waits for the finance manager." actions={session.can("funds.expenses", "create") ? <ExpenseDialog projects={session.projects} categories={(cats ?? []) as { id: string; name: string }[]} accounts={(accounts ?? []) as { id: string; name: string; currency: string }[]} /> : null} />
      <Tiles
        tiles={[
          { label: `Spent (${range?.label ?? "all time"})`, value: money(approved.reduce((s, r) => s + Number(r.amount_tzs), 0)), sub: `${approved.length} expenses` },
          { label: "Input VAT", value: money(approved.reduce((s, r) => s + Number(r.vat_amount) * (Number(r.amount_tzs) / Number(r.amount)), 0)) },
          { label: "Biggest category", value: top ? top[0] : "-", sub: top ? money(top[1]) : undefined },
          { label: "Waiting for approval", value: String((pending ?? []).length), tone: (pending ?? []).length ? "warning" : undefined },
        ]}
      />
      <PendingExpenses
        canApprove={session.can("funds.expenses", "approve")}
        rows={((pending ?? []) as unknown as { id: string; expense_date: string; description: string; supplier: string | null; amount: number; currency: string; created_by: string; project: { code: string } | null }[]).map((r) => ({ ...r, project: r.project?.code ?? "", created_by_name: who.get(r.created_by) ?? "Staff" }))}
      />
      <RecordTable
        rows={rows}
        searchKeys={["description", "supplier", "reference", "category.name"]}
        statusKey="status"
        exportName="expenses"
        emptyTitle="No expenses in these dates"
        columns={[
          { key: "expense_date", header: "Date", kind: "date" },
          { key: "description", header: "What for", kind: "strong" },
          { key: "supplier", header: "Paid to" },
          { key: "category.name", header: "Category" },
          { key: "project.code", header: "Project" },
          { key: "method_label", header: "Paid by" },
          { key: "account.name", header: "Account" },
          { key: "amount", header: "Amount", kind: "money" },
          { key: "repeats", header: "Repeats" },
          { key: "status", header: "Status", kind: "status" },
        ]}
      />
    </>
  );
}
