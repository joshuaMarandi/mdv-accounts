import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { ProjectPicker } from "@/components/patterns/project-picker";

type Bal = { customer_id: string; customer_name: string; outstanding: number; overdue: number; credit: number; b_current: number; b_1_30: number; b_31_60: number; b_61_90: number; b_90_plus: number; open_invoices: number; last_payment: string | null };

/** What every customer owes, by age, and the credit they hold. */
export default async function BalancesPage({ searchParams }: PageProps<"/payments/balances">) {
  const session = await requirePermission("payments.balances", "view");
  const sp = await searchParams;
  const project = typeof sp.project === "string" && session.projects.some((p) => p.id === sp.project) ? sp.project : null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("customer_balances", { p_as_of: new Date().toISOString().slice(0, 10), p_project: project });
  const rows = ((data ?? []) as Bal[]).map((b) => ({ ...b, id: b.customer_id, tzs: "TZS" })).sort((a, b) => b.outstanding - a.outstanding);
  const sum = (k: keyof Bal) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  return (
    <>
      <PageHeader title="Customer balances" description="Outstanding by age (days past the due date), and credit held: advances, overpayments, credit notes not yet used. In TZS." actions={<ProjectPicker projects={session.projects} value={project} />} />
      <Tiles
        tiles={[
          { label: "Outstanding", value: money(sum("outstanding")), sub: `${rows.filter((r) => r.outstanding > 0).length} customers` },
          { label: "Overdue", value: money(sum("overdue")), tone: sum("overdue") > 0 ? "danger" : undefined },
          { label: "Over 90 days", value: money(sum("b_90_plus")), tone: sum("b_90_plus") > 0 ? "danger" : undefined },
          { label: "Credit held", value: money(sum("credit")), tone: "success" },
        ]}
      />
      <RecordTable
        rows={rows}
        hrefBase="/customers"
        searchKeys={["customer_name"]}
        exportName="customer-balances"
        dateFilter={false}
        emptyTitle="Nobody owes anything"
        columns={[
          { key: "customer_name", header: "Customer", kind: "strong" },
          { key: "open_invoices", header: "Open invoices", kind: "number" },
          { key: "b_current", header: "Not yet due", kind: "money", currencyKey: "tzs" },
          { key: "b_1_30", header: "1–30 days", kind: "money", currencyKey: "tzs" },
          { key: "b_31_60", header: "31–60", kind: "money", currencyKey: "tzs" },
          { key: "b_61_90", header: "61–90", kind: "money", currencyKey: "tzs" },
          { key: "b_90_plus", header: "Over 90", kind: "money", currencyKey: "tzs" },
          { key: "outstanding", header: "Total owed", kind: "money", currencyKey: "tzs" },
          { key: "credit", header: "Credit", kind: "money", currencyKey: "tzs" },
          { key: "last_payment", header: "Last payment", kind: "date" },
        ]}
      />
    </>
  );
}
