import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { CYCLE_LABEL, SubscriptionActions, periodPrice, type Cycle, type PackageRow } from "@/components/subscriptions/widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { displayStatus, docHref, money, statusMeta } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";

type Sub = {
  id: string;
  customer_id: string;
  package_id: string;
  status: string;
  cycle: Cycle;
  quantity: number;
  start_date: string;
  trial_ends_on: string | null;
  next_billing_date: string;
  cancel_at_period_end: boolean;
  cancelled_at: string | null;
  auto_invoice: boolean;
  billing_emails: string[];
  billing_phones: string[];
  notes: string | null;
  source_app: string | null;
  external_id: string | null;
  customer: { name: string; email: string | null } | null;
  package: PackageRow | null;
  project: { code: string; name: string } | null;
};
type Doc = { id: string; type: string; number: string | null; status: string; issue_date: string; due_date: string | null; period_start: string | null; period_end: string | null; billing_kind: string | null; total: number; balance: number; currency: string };

export default async function SubscriptionPage({ params }: PageProps<"/subscriptions/[id]">) {
  const session = await requirePermission("subscriptions.list", "view");
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("subscriptions").select("*, customer:customers(name, email), package:packages(*), project:projects(code, name)").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!data) notFound();
  const s = data as unknown as Sub;
  const [{ data: docs }, { data: pk }] = await Promise.all([
    supabase.from("documents").select("id, type, number, status, issue_date, due_date, period_start, period_end, billing_kind, total, balance, currency").eq("subscription_id", id).is("deleted_at", null).order("issue_date", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("packages").select("*").is("deleted_at", null).or(`active.eq.true,id.eq.${s.package_id}`).order("name"),
  ]);
  const today = todayISO();
  const m = statusMeta(s.status);
  const price = s.package ? periodPrice(s.package, s.cycle, s.quantity) : 0;
  const currency = s.package?.currency ?? "TZS";
  const rows = (docs ?? []) as Doc[];
  const owed = rows.filter((d) => d.type === "invoice" && ["sent", "partly_paid"].includes(d.status)).reduce((t, d) => t + Number(d.balance), 0);
  return (
    <>
      <PageHeader
        title={`${s.package?.name ?? "Subscription"} · ${s.customer?.name ?? ""}`}
        description={`${s.quantity} ${s.package?.unit_name ?? "unit"}${s.quantity === 1 ? "" : "s"}, ${(CYCLE_LABEL[s.cycle] ?? s.cycle).toLowerCase()}, ${money(price, currency)} each period before VAT`}
        actions={<SubscriptionActions sub={s} packages={(pk ?? []) as PackageRow[]} canEdit={session.can("subscriptions.list", "edit")} />}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Subscription</h2>
            <StatusChip status={s.status} tone={m.tone} label={s.cancel_at_period_end ? "Ends with this period" : m.label} />
          </div>
          <dl className="mt-4 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
            {[
              ["Customer", <Link key="c" className="text-primary hover:underline" href={`/customers/${s.customer_id}`}>{s.customer?.name}</Link>],
              ["Package", s.package?.name ?? "-"],
              ["Project", s.project ? `${s.project.code} · ${s.project.name}` : "-"],
              ["Started", formatDate(s.start_date)],
              ...(s.trial_ends_on ? [["Trial ends", formatDate(s.trial_ends_on)]] : []),
              ["Next period starts", s.status === "cancelled" ? "-" : formatDate(s.next_billing_date)],
              ["Invoices", s.auto_invoice ? "Made and sent by themselves" : "Not automatic"],
              ["Sent to", s.billing_emails.length ? s.billing_emails.join(", ") : (s.customer?.email ?? "No email")],
              ...(s.billing_phones.length ? [["SMS to", s.billing_phones.join(", ")]] : []),
              ["Owed now", money(owed, currency)],
              ["From", s.source_app ? `${s.source_app.toUpperCase()}${s.external_id ? ` (its id ${s.external_id})` : ""}` : "Started here"],
              ...(s.cancelled_at ? [["Cancelled", formatDate(s.cancelled_at)]] : []),
              ...(s.notes ? [["Notes", s.notes]] : []),
            ].map(([k, v]) => (
              <div key={String(k)} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Invoices and credit notes</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {rows.map((d) => {
              const st = displayStatus(d, today);
              const dm = statusMeta(st);
              return (
                <li key={d.id}>
                  <Link href={docHref(d)} className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5">
                    <span>
                      <span className="font-medium">{d.number ?? "Draft"}</span>
                      <span className="block text-xs text-muted-foreground">
                        {d.type === "credit_note" ? "Credit for a change" : d.billing_kind === "proration" ? "Change for the rest of the period" : d.period_start ? `${formatDate(d.period_start)} to ${formatDate(d.period_end)}` : formatDate(d.issue_date)}
                        {d.type === "invoice" && d.due_date ? ` · due ${formatDate(d.due_date)}` : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-right tabular-nums">
                        {money(d.type === "credit_note" ? -d.total : d.total, d.currency)}
                        {d.type === "invoice" && Number(d.balance) > 0 && d.status !== "void" ? <span className="block text-xs text-muted-foreground">{money(d.balance, d.currency)} left</span> : null}
                      </span>
                      <StatusChip status={st} tone={dm.tone} label={dm.label} />
                    </span>
                  </Link>
                </li>
              );
            })}
            {!rows.length ? <li className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">No invoices yet. The first one goes out a week before the period starts.</li> : null}
          </ul>
        </section>
      </div>
    </>
  );
}
