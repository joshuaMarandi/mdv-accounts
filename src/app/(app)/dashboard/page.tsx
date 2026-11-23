import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-title";
import { HeaderDates } from "@/components/shell/header-tools";
import { Tiles } from "@/components/patterns/tiles";
import { ProjectPicker } from "@/components/patterns/project-picker";
import { HBars, MoneyInOutChart } from "@/components/charts/money-charts";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rangeFromParams } from "@/lib/date-range";
import { money } from "@/lib/sales";

type Summary = {
  invoiced: number; received: number; expenses: number; outstanding: number; overdue: number; overdue_count: number; advances: number; pending_payments: number; pending_payments_amount: number;
  due_this_week: number; expenses_waiting: number; requests_waiting: number; credit_notes_waiting: number; failed_messages: number;
  months: { month: string; money_in: number; money_out: number }[]; by_project: { code: string; name: string; outstanding: number }[];
  top_customers: { id: string; name: string; outstanding: number }[]; aging: { current: number; d1_30: number; d31_60: number; d61_90: number; d90_plus: number };
};

/** Money in and out for every MDV project (or one), this month unless other dates are chosen. */
export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const session = await requirePermission("dashboard", "view");
  const sp = await searchParams;
  const project = typeof sp.project === "string" && session.projects.some((p) => p.id === sp.project) ? sp.project : null;
  const range = rangeFromParams(sp, { defaultMonth: true }) ?? { from: "2000-01-01", to: new Date().toISOString().slice(0, 10), label: "All time" };
  const supabase = await createClient();
  const [{ data }, { data: company }, { count: users }] = await Promise.all([
    supabase.rpc("dashboard_summary", { p_from: range.from, p_to: range.to, p_project: project }),
    supabase.from("companies").select("tin, phone, email, address").maybeSingle(),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("is_active", true),
  ]);
  const s = (data ?? {}) as Summary;
  const c = (company ?? {}) as { tin?: string | null; phone?: string | null; email?: string | null; address?: string | null };
  const setup = [
    { done: !!(c.tin && c.phone && c.email && c.address), label: "Company details for the letterhead", href: "/settings/company" },
    { done: (users ?? 0) > 1, label: "Invite the finance manager and accountants", href: "/settings/users" },
  ].filter((x) => !x.done);
  const todo = [
    { n: s.overdue_count, label: "overdue invoices", href: "/sales/invoices", tone: "danger" },
    { n: s.due_this_week, label: "invoices due this week", href: "/sales/invoices", tone: "warning" },
    { n: s.pending_payments, label: "payments to confirm", href: "/payments", tone: "warning" },
    { n: s.expenses_waiting, label: "expenses waiting for approval", href: "/funds/expenses", tone: "warning" },
    { n: s.requests_waiting, label: "fund requests waiting", href: "/funds/requests", tone: "warning" },
    { n: s.credit_notes_waiting, label: "credit notes to approve", href: "/sales/credit-notes", tone: "warning" },
    { n: s.failed_messages, label: "emails or SMS that failed", href: "/settings/messages", tone: "danger" },
  ].filter((t) => t.n > 0);
  const net = Number(s.received ?? 0) - Number(s.expenses ?? 0);

  return (
    <>
      <HeaderDates first="month" defaultMonth />
      <PageHeader title="Dashboard" description={`${range.label}. Money in is confirmed payments; money out is approved expenses. In TZS.`} actions={<ProjectPicker projects={session.projects} value={project} />} />
      <Tiles
        tiles={[
          { label: "Invoiced", value: money(s.invoiced), href: "/sales/invoices" },
          { label: "Received", value: money(s.received), href: "/payments" },
          { label: "Expenses", value: money(s.expenses), href: "/funds/expenses" },
          { label: "Net (received less expenses)", value: money(net), tone: net < 0 ? "danger" : "success" },
        ]}
      />
      <Tiles
        tiles={[
          { label: "Customers owe now", value: money(s.outstanding), href: "/payments/balances", tone: s.outstanding > 0 ? "warning" : undefined },
          { label: "Overdue", value: money(s.overdue), sub: `${s.overdue_count ?? 0} invoices`, href: "/sales/invoices", tone: s.overdue > 0 ? "danger" : undefined },
          { label: "Advances held (credit)", value: money(s.advances), href: "/payments/balances" },
          { label: "Pending payments", value: money(s.pending_payments_amount), sub: `${s.pending_payments ?? 0} to confirm`, href: "/payments", tone: s.pending_payments ? "warning" : undefined },
        ]}
      />
      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Money in and out, last 12 months</CardTitle>
            <CardDescription>Confirmed payments and approved expenses by month.</CardDescription>
          </CardHeader>
          <CardContent>
            <MoneyInOutChart months={s.months ?? []} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>To do</CardTitle>
            <CardDescription>What needs someone now.</CardDescription>
          </CardHeader>
          <CardContent>
            {todo.length === 0 && setup.length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting.</p> : null}
            <ul className="space-y-2">
              {todo.map((t) => (
                <li key={t.label}>
                  <Link href={t.href} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm hover:bg-muted/50">
                    <span>
                      <span className={`mr-2 font-semibold tabular-nums ${t.tone === "danger" ? "text-danger" : "text-warning"}`}>{t.n}</span>
                      {t.label}
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {setup.map((x) => (
                <li key={x.label}>
                  <Link href={x.href} className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-sm hover:bg-muted/50">
                    {x.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />} Set up: {x.label}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Owed by project</CardTitle>
          </CardHeader>
          <CardContent>
            <HBars label="Owed" items={(s.by_project ?? []).map((p) => ({ name: p.code, value: Number(p.outstanding) }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Owed by age</CardTitle>
            <CardDescription>Days past the due date.</CardDescription>
          </CardHeader>
          <CardContent>
            <HBars
              label="Owed"
              emphasizeLast
              items={s.aging ? [
                { name: "Not yet due", value: Number(s.aging.current) },
                { name: "1–30 days", value: Number(s.aging.d1_30) },
                { name: "31–60", value: Number(s.aging.d31_60) },
                { name: "61–90", value: Number(s.aging.d61_90) },
                { name: "Over 90", value: Number(s.aging.d90_plus) },
              ] : []}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top customers by balance</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-1.5 text-sm">
              {(s.top_customers ?? []).map((t, i) => (
                <li key={t.id} className="flex justify-between gap-2">
                  <Link href={`/customers/${t.id}`} className="truncate text-primary hover:underline">
                    {i + 1}. {t.name}
                  </Link>
                  <span className="tabular-nums">{money(t.outstanding)}</span>
                </li>
              ))}
              {!(s.top_customers ?? []).length ? <li className="text-muted-foreground">Nobody owes anything.</li> : null}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
