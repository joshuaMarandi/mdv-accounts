import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { METHODS, money } from "@/lib/sales";
import { rangeFromParams } from "@/lib/date-range";

type Row = { id: string; payment_date: string; receipt_number: string | null; method: string; reference: string | null; amount: number; currency: string; amount_tzs: number; unallocated: number; status: string; source: string; customer: { name: string } | null; project: { code: string } | null };

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const session = await requirePermission("payments.received", "view");
  // The month (or dates) in the top bar: the cards and the table follow it.
  const range = rangeFromParams(await searchParams, { defaultMonth: true });
  const supabase = await createClient();
  let query = supabase
    .from("payments")
    .select("id, payment_date, receipt_number, method, reference, amount, currency, amount_tzs, unallocated, status, source, customer:customers(name), project:projects(code)")
    .is("deleted_at", null);
  if (range) query = query.gte("payment_date", range.from).lte("payment_date", range.to);
  const { data } = await query
    .order("status", { ascending: true })
    .order("payment_date", { ascending: false })
    .limit(3000);
  const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, method_label: METHODS[r.method] ?? r.method, receipt: r.receipt_number ?? (r.status === "pending" ? "Pending" : "-") }));
  const confirmed = rows.filter((r) => r.status === "confirmed");
  const pending = rows.filter((r) => r.status === "pending");
  return (
    <>
      <PageHeader
        title="Payments received"
        description="Money received from customers. Pending payments count once they are seen in the bank and confirmed."
        actions={
          session.can("payments.received", "create") ? (
            <Button asChild className="h-10">
              <Link href="/payments/new">
                <Plus /> Record payment
              </Link>
            </Button>
          ) : null
        }
      />
      <Tiles
        tiles={[
          { label: "Received", value: money(confirmed.reduce((s, r) => s + Number(r.amount_tzs), 0)), sub: `${confirmed.length} payments` },
          { label: "Pending, to confirm", value: money(pending.reduce((s, r) => s + Number(r.amount_tzs), 0)), sub: `${pending.length} payments`, tone: pending.length ? "warning" : undefined },
          { label: "Advances and overpaid (credit)", value: money(confirmed.reduce((s, r) => s + Number(r.unallocated) * (Number(r.amount_tzs) / Number(r.amount)), 0)), sub: "Used on the next invoices", href: "/payments/balances" },
        ]}
      />
      <RecordTable
        rows={rows}
        hrefBase="/payments"
        searchKeys={["receipt", "customer.name", "reference"]}
        statusKey="status"
        exportName="payments"
        emptyTitle="No payments yet"
        columns={[
          { key: "payment_date", header: "Date", kind: "date" },
          { key: "receipt", header: "Receipt", kind: "strong" },
          { key: "customer.name", header: "Customer" },
          { key: "project.code", header: "Project" },
          { key: "method_label", header: "Method" },
          { key: "reference", header: "Reference" },
          { key: "amount", header: "Amount", kind: "money" },
          { key: "unallocated", header: "Not yet used", kind: "money" },
          { key: "status", header: "Status", kind: "status" },
        ]}
      />
    </>
  );
}
