import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export default async function CustomersPage() {
  const session = await requirePermission("catalog.customers", "view");
  const supabase = await createClient();
  const [{ data: customers }, { data: balances }] = await Promise.all([
    supabase.from("customers").select("id, kind, name, tin, email, phone, city, currency, source_app").is("deleted_at", null).order("name").limit(5000),
    session.can("payments.balances", "view") || session.can("sales.invoices", "view") ? supabase.rpc("customer_balances") : Promise.resolve({ data: [] }),
  ]);
  const owed = new Map(((balances ?? []) as { customer_id: string; outstanding: number; overdue: number; credit: number }[]).map((b) => [b.customer_id, b]));
  const rows = ((customers ?? []) as Record<string, unknown>[]).map((c) => {
    const b = owed.get(c.id as string);
    return { ...c, outstanding: b?.outstanding ?? 0, overdue: b?.overdue ?? 0, credit: b?.credit ?? 0, tzs: "TZS", from: c.source_app ? String(c.source_app).toUpperCase() : "Added here" };
  });
  return (
    <>
      <PageHeader
        title="Customers"
        description="Companies and people MDV sells to. Those that came from an MDV app say which one."
        actions={
          session.can("catalog.customers", "create") ? (
            <Button asChild className="h-10">
              <Link href="/customers/new">
                <Plus /> New customer
              </Link>
            </Button>
          ) : null
        }
      />
      <RecordTable
        rows={rows}
        hrefBase="/customers"
        searchKeys={["name", "tin", "email", "phone", "city"]}
        exportName="customers"
        dateFilter={false}
        emptyTitle="No customers yet"
        emptyDescription="Add the first customer, or connect an MDV app to bring its customers in."
        columns={[
          { key: "name", header: "Customer", kind: "strong" },
          { key: "tin", header: "TIN" },
          { key: "phone", header: "Phone" },
          { key: "email", header: "Email" },
          { key: "from", header: "From" },
          { key: "outstanding", header: "Owes (TZS)", kind: "money", currencyKey: "tzs" },
          { key: "overdue", header: "Overdue (TZS)", kind: "money", currencyKey: "tzs" },
          { key: "credit", header: "Credit (TZS)", kind: "money", currencyKey: "tzs" },
        ]}
      />
    </>
  );
}
