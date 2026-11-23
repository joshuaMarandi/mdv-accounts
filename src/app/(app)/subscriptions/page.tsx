import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { CYCLE_LABEL, CYCLE_MONTHS, StartSubscriptionDialog, periodPrice, type PackageRow } from "@/components/subscriptions/widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";

type Row = {
  id: string;
  status: string;
  cycle: string;
  quantity: number;
  start_date: string;
  next_billing_date: string;
  trial_ends_on: string | null;
  cancel_at_period_end: boolean;
  source_app: string | null;
  customer: { name: string } | null;
  package: Pick<PackageRow, "name" | "currency" | "price_month" | "price_quarter" | "price_year" | "units_included" | "extra_unit_price_month"> | null;
  project: { code: string } | null;
};

/** Package subscriptions: invoiced each period by themselves, suspended when unpaid. */
export default async function SubscriptionsPage() {
  const session = await requirePermission("subscriptions.list", "view");
  const supabase = await createClient();
  const canCreate = session.can("subscriptions.list", "create");
  const [{ data }, { data: pk }, { data: cu }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("id, status, cycle, quantity, start_date, next_billing_date, trial_ends_on, cancel_at_period_end, source_app, customer:customers(name), package:packages(name, currency, price_month, price_quarter, price_year, units_included, extra_unit_price_month), project:projects(code)")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(3000),
    supabase.from("packages").select("*").is("deleted_at", null).eq("active", true).order("name"),
    canCreate ? supabase.from("customers").select("id, name, email, phone").is("deleted_at", null).order("name").limit(5000) : Promise.resolve({ data: [] }),
  ]);
  const rows = ((data ?? []) as unknown as Row[]).map((r) => {
    const price = r.package ? periodPrice(r.package, r.cycle, r.quantity) : 0;
    return {
      ...r,
      price,
      currency: r.package?.currency ?? "TZS",
      monthly: price / (CYCLE_MONTHS[r.cycle] ?? 1),
      cycle_label: CYCLE_LABEL[r.cycle] ?? r.cycle,
      source: r.source_app ? r.source_app.toUpperCase() : "By hand",
      next: r.status === "cancelled" || r.cancel_at_period_end ? null : r.status === "trial" ? r.trial_ends_on : r.next_billing_date,
    };
  });
  const live = rows.filter((r) => ["active", "past_due"].includes(r.status) && r.currency === "TZS");
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const customers = ((cu ?? []) as { id: string; name: string; email: string | null; phone: string | null }[]).map((c) => ({ value: c.id, label: c.name, hint: c.email ?? c.phone ?? undefined, email: c.email }));
  return (
    <>
      <PageHeader
        title="Subscriptions"
        description="Invoiced by themselves each period, with reminders; suspended when unpaid after the grace days and back when paid."
        actions={canCreate ? <StartSubscriptionDialog packages={(pk ?? []) as PackageRow[]} customers={customers} /> : null}
      />
      <Tiles
        tiles={[
          { label: "Monthly recurring (TZS)", value: money(live.reduce((s, r) => s + r.monthly, 0)), sub: `${live.length} paying, before VAT` },
          { label: "On trial", value: String(count("trial")) },
          { label: "Past due", value: String(count("past_due")), tone: count("past_due") ? "warning" : undefined },
          { label: "Suspended", value: String(count("suspended")), tone: count("suspended") ? "danger" : undefined },
        ]}
      />
      <RecordTable
        rows={rows}
        hrefBase="/subscriptions"
        searchKeys={["customer.name", "package.name", "source"]}
        statusKey="status"
        exportName="subscriptions"
        emptyTitle="No subscriptions yet"
        emptyDescription="FMS and the other apps start them through the API; you can also start one here."
        dateFilter={false}
        columns={[
          { key: "customer.name", header: "Customer", kind: "strong" },
          { key: "package.name", header: "Package" },
          { key: "quantity", header: "Units", kind: "number", align: "right" },
          { key: "cycle_label", header: "Billing" },
          { key: "price", header: "Each period", kind: "money", currencyKey: "currency", align: "right" },
          { key: "next", header: "Next invoice / trial ends", kind: "date" },
          { key: "project.code", header: "Project" },
          { key: "source", header: "From" },
          { key: "status", header: "Status", kind: "status" },
        ]}
      />
    </>
  );
}
