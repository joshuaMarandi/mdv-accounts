import Link from "next/link";
import { PageHeader } from "@/components/shell/page-title";
import { HeaderDates } from "@/components/shell/header-tools";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { ProjectPicker } from "@/components/patterns/project-picker";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rangeFromParams } from "@/lib/date-range";
import { METHODS, money } from "@/lib/sales";
import { cn } from "@/lib/utils";

const TABS = [
  ["sales", "Sales"],
  ["payments", "Payments received"],
  ["expenses", "Expenses"],
  ["vat", "VAT"],
  ["pl", "Profit and loss"],
] as const;
const GROUPS = [
  ["project", "By project"],
  ["customer", "By customer"],
  ["product", "By product"],
  ["month", "By month"],
] as const;

/** Reports for the dates in the top bar (this month by default) and one project or all; every table exports. */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const session = await requirePermission("reports", "view");
  const sp = await searchParams;
  const tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? "sales") as (typeof TABS)[number][0];
  const group = (GROUPS.find(([k]) => k === sp.group)?.[0] ?? "project") as (typeof GROUPS)[number][0];
  const project = typeof sp.project === "string" && session.projects.some((p) => p.id === sp.project) ? sp.project : null;
  const range = rangeFromParams(sp, { defaultMonth: true }) ?? { from: "2000-01-01", to: new Date().toISOString().slice(0, 10), label: "All time" };
  const supabase = await createClient();
  const keep = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "tab" && k !== "group") q.set(k, v);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    return `/reports?${q}`;
  };
  const canExport = session.can("reports", "export");
  const title = `${TABS.find(([k]) => k === tab)![1]} · ${range.label}`;

  let body: React.ReactNode = null;
  if (tab === "sales") {
    const { data } = await supabase.rpc("sales_report", { p_from: range.from, p_to: range.to, p_group: group, p_project: project });
    const rows = ((data ?? []) as { label: string; documents: number; net: number; vat: number; total: number; paid: number | null; outstanding: number | null }[]).map((r, i) => ({ ...r, id: String(i), tzs: "TZS" })).sort((a, b) => (group === "month" ? b.label.localeCompare(a.label) : Number(b.total) - Number(a.total)));
    body = (
      <>
        <div className="flex flex-wrap gap-1">
          {GROUPS.map(([k, l]) => (
            <Link key={k} href={keep({ tab, group: k })} className={cn("rounded-full border px-3 py-1 text-sm", k === group ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/60")}>
              {l}
            </Link>
          ))}
        </div>
        <Tiles tiles={[{ label: "Sales without VAT", value: money(rows.reduce((s, r) => s + Number(r.net), 0)) }, { label: "VAT", value: money(rows.reduce((s, r) => s + Number(r.vat), 0)) }, { label: "Total invoiced", value: money(rows.reduce((s, r) => s + Number(r.total), 0)) }]} />
        <RecordTable
          rows={rows}
          dateFilter={false}
          canExport={canExport}
          exportName={`sales-${group}-${range.from}-${range.to}`}
          columns={[
            { key: "label", header: GROUPS.find(([k]) => k === group)![1].replace("By ", "").replace(/^\w/, (c) => c.toUpperCase()), kind: "strong" },
            { key: "documents", header: "Invoices", kind: "number" },
            { key: "net", header: "Without VAT", kind: "money", currencyKey: "tzs" },
            { key: "vat", header: "VAT", kind: "money", currencyKey: "tzs" },
            { key: "total", header: "Total", kind: "money", currencyKey: "tzs" },
            ...(group !== "product" ? [{ key: "paid", header: "Paid", kind: "money" as const, currencyKey: "tzs" }, { key: "outstanding", header: "Still owed", kind: "money" as const, currencyKey: "tzs" }] : []),
          ]}
        />
      </>
    );
  } else if (tab === "payments") {
    let q = supabase.from("payments").select("id, payment_date, receipt_number, method, reference, amount, currency, amount_tzs, customer:customers(name), project:projects(code), account:money_accounts(name)").eq("status", "confirmed").is("deleted_at", null).gte("payment_date", range.from).lte("payment_date", range.to).order("payment_date", { ascending: false }).limit(5000);
    if (project) q = q.eq("project_id", project);
    const { data } = await q;
    const rows = ((data ?? []) as unknown as { method: string; amount_tzs: number; account: { name: string } | null }[]).map((r) => ({ ...r, method_label: METHODS[r.method] ?? r.method, tzs: "TZS" }));
    const byMethod = new Map<string, number>();
    for (const r of rows) byMethod.set(r.method_label, (byMethod.get(r.method_label) ?? 0) + Number(r.amount_tzs));
    body = (
      <>
        <Tiles tiles={[{ label: "Received", value: money(rows.reduce((s, r) => s + Number(r.amount_tzs), 0)), sub: `${rows.length} payments` }, ...[...byMethod.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => ({ label: k, value: money(v) }))]} />
        <RecordTable
          rows={rows as unknown as Record<string, unknown>[]}
          hrefBase="/payments"
          dateFilter={false}
          canExport={canExport}
          exportName={`payments-${range.from}-${range.to}`}
          columns={[
            { key: "payment_date", header: "Date", kind: "date" },
            { key: "receipt_number", header: "Receipt", kind: "strong" },
            { key: "customer.name", header: "Customer" },
            { key: "project.code", header: "Project" },
            { key: "method_label", header: "Method" },
            { key: "account.name", header: "Account" },
            { key: "reference", header: "Reference" },
            { key: "amount", header: "Amount", kind: "money" },
            { key: "amount_tzs", header: "In TZS", kind: "money", currencyKey: "tzs" },
          ]}
        />
      </>
    );
  } else if (tab === "expenses") {
    let q = supabase.from("expenses").select("id, expense_date, description, supplier, amount_tzs, vat_amount, fx_rate, category:expense_categories(name), project:projects(code)").eq("status", "approved").is("deleted_at", null).gte("expense_date", range.from).lte("expense_date", range.to).limit(10000);
    if (project) q = q.eq("project_id", project);
    const [{ data }, { data: budget }] = await Promise.all([q, supabase.rpc("budget_report", { p_year: Number(range.to.slice(0, 4)) })]);
    const byKey = new Map<string, { id: string; project: string; category: string; spent: number; vat: number; count: number; tzs: string }>();
    for (const e of (data ?? []) as unknown as { amount_tzs: number; vat_amount: number; fx_rate: number; category: { name: string } | null; project: { code: string } | null }[]) {
      const k = `${e.project?.code}|${e.category?.name ?? "Uncategorised"}`;
      const cur = byKey.get(k) ?? { id: k, project: e.project?.code ?? "", category: e.category?.name ?? "Uncategorised", spent: 0, vat: 0, count: 0, tzs: "TZS" };
      cur.spent += Number(e.amount_tzs);
      cur.vat += Number(e.vat_amount) * Number(e.fx_rate);
      cur.count++;
      byKey.set(k, cur);
    }
    const budgets = new Map(((budget ?? []) as { project_code: string; category: string; budget: number }[]).map((b) => [`${b.project_code}|${b.category}`, b.budget]));
    const rows = [...byKey.values()].map((r) => ({ ...r, budget_year: budgets.get(`${r.project}|${r.category}`) ?? null })).sort((a, b) => b.spent - a.spent);
    body = (
      <>
        <Tiles tiles={[{ label: "Spent", value: money(rows.reduce((s, r) => s + r.spent, 0)) }, { label: "Input VAT", value: money(rows.reduce((s, r) => s + r.vat, 0)) }, { label: "Expenses", value: String(rows.reduce((s, r) => s + r.count, 0)) }]} />
        <RecordTable
          rows={rows}
          dateFilter={false}
          canExport={canExport}
          exportName={`expenses-${range.from}-${range.to}`}
          columns={[
            { key: "project", header: "Project", kind: "strong" },
            { key: "category", header: "Category" },
            { key: "count", header: "Expenses", kind: "number" },
            { key: "spent", header: "Spent", kind: "money", currencyKey: "tzs" },
            { key: "vat", header: "Input VAT", kind: "money", currencyKey: "tzs" },
            { key: "budget_year", header: "Budget for the year", kind: "money", currencyKey: "tzs" },
          ]}
        />
      </>
    );
  } else if (tab === "vat") {
    const { data } = await supabase.rpc("vat_summary", { p_from: range.from, p_to: range.to });
    const v = (data ?? {}) as { output_vat: number; output_credit_vat: number; taxable_sales: number; input_vat: number };
    const payable = Number(v.output_vat ?? 0) - Number(v.output_credit_vat ?? 0) - Number(v.input_vat ?? 0);
    body = (
      <>
        <Tiles
          tiles={[
            { label: "Taxable sales (invoices, without VAT)", value: money(v.taxable_sales) },
            { label: "Output VAT (invoices less credit notes)", value: money(Number(v.output_vat ?? 0) - Number(v.output_credit_vat ?? 0)) },
            { label: "Input VAT (expenses)", value: money(v.input_vat) },
            { label: payable >= 0 ? "VAT to pay" : "VAT to claim back", value: money(Math.abs(payable)), tone: payable >= 0 ? "warning" : "success" },
          ]}
        />
        <p className="text-sm text-muted-foreground">A guide for the VAT return from the invoices and expenses recorded here. Check it against TRA&apos;s figures (EFD/VFD receipts) before filing.</p>
      </>
    );
  } else {
    const { data } = await supabase.rpc("profit_loss", { p_from: range.from, p_to: range.to, p_project: project });
    const rows = ((data ?? []) as { section: string; label: string; amount: number }[]).map((r, i) => ({ ...r, id: String(i), tzs: "TZS", section_label: r.section === "income" ? "Income" : "Expense" }));
    const income = rows.filter((r) => r.section === "income").reduce((s, r) => s + Number(r.amount), 0);
    const expense = rows.filter((r) => r.section === "expense").reduce((s, r) => s + Number(r.amount), 0);
    body = (
      <>
        <Tiles tiles={[{ label: "Income (without VAT)", value: money(income) }, { label: "Expenses (without VAT)", value: money(expense) }, { label: income - expense >= 0 ? "Profit" : "Loss", value: money(Math.abs(income - expense)), tone: income - expense >= 0 ? "success" : "danger" }]} />
        <RecordTable
          rows={rows}
          dateFilter={false}
          canExport={canExport}
          exportName={`profit-and-loss-${range.from}-${range.to}`}
          columns={[
            { key: "section_label", header: "", kind: "strong" },
            { key: "label", header: "Line" },
            { key: "amount", header: "Amount", kind: "money", currencyKey: "tzs" },
          ]}
        />
        <p className="text-sm text-muted-foreground">Simple profit and loss: invoiced income less credit notes, minus approved expenses and write-offs. A full ledger comes later.</p>
      </>
    );
  }

  return (
    <>
      <HeaderDates first="month" defaultMonth />
      <PageHeader title="Reports" description={`${title}. In TZS; dates in the top bar.`} actions={<ProjectPicker projects={session.projects} value={project} />} />
      <nav className="flex flex-wrap gap-1 border-b pb-2" aria-label="Reports">
        {TABS.map(([k, l]) => (
          <Link key={k} href={keep({ tab: k })} className={cn("rounded-md px-3 py-1.5 text-sm font-medium", k === tab ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            {l}
          </Link>
        ))}
        <Link href="/payments/balances" className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
          Outstanding and aging
        </Link>
        <Link href="/funds" className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
          Project funds
        </Link>
      </nav>
      {body}
    </>
  );
}
