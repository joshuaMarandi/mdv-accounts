import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Pencil, Receipt, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { displayStatus, docHref, money } from "@/lib/sales";
import { todayISO } from "@/lib/utils";
import { DeleteCustomerButton } from "./delete-button";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const session = await requirePermission("catalog.customers", "view");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: c }, { data: contacts }, { data: docs }, { data: pays }, { data: bal }] = await Promise.all([
    supabase.from("customers").select("*").eq("id", id).maybeSingle(),
    supabase.from("customer_contacts").select("id, name, position, email, phone, is_billing").eq("customer_id", id).order("created_at"),
    supabase.from("documents").select("id, type, number, status, issue_date, due_date, valid_until, currency, total, balance").eq("customer_id", id).order("issue_date", { ascending: false }).limit(500),
    supabase.from("payments").select("id, payment_date, receipt_number, method, reference, amount, currency, status, unallocated").eq("customer_id", id).order("payment_date", { ascending: false }).limit(500),
    supabase.rpc("customer_balances"),
  ]);
  if (!c) notFound();
  const cust = c as { id: string; name: string; kind: string; tin: string | null; vrn: string | null; email: string | null; phone: string | null; address: string | null; city: string | null; currency: string; terms_days: number; credit_limit: number | null; source_app: string | null; notes: string | null };
  const b = ((bal ?? []) as { customer_id: string; outstanding: number; overdue: number; credit: number; open_invoices: number; last_payment: string | null }[]).find((x) => x.customer_id === id);
  const today = todayISO();
  const docRows = ((docs ?? []) as { id: string; type: string; status: string; valid_until: string | null; due_date: string | null; balance: number }[]).map((d) => ({
    ...d,
    kind: { quotation: "Quotation", invoice: "Invoice", delivery_note: "Delivery note", credit_note: "Credit note" }[d.type] ?? d.type,
    shown: displayStatus(d, today),
    href: docHref(d),
  }));

  return (
    <>
      <PageHeader
        title={cust.name}
        description={[cust.kind === "person" ? "Person" : "Company", cust.tin ? `TIN ${cust.tin}` : "", cust.source_app ? `from ${cust.source_app.toUpperCase()}` : ""].filter(Boolean).join(" · ")}
        actions={
          <>
            {session.can("sales.quotations", "create") ? (
              <Button asChild variant="outline" className="h-10">
                <Link href={`/sales/quotations/new?customer=${id}`}>
                  <FileText /> New quotation
                </Link>
              </Button>
            ) : null}
            {session.can("sales.invoices", "create") ? (
              <Button asChild variant="outline" className="h-10">
                <Link href={`/sales/invoices/new?customer=${id}`}>
                  <FileText /> New invoice
                </Link>
              </Button>
            ) : null}
            {session.can("payments.received", "create") ? (
              <Button asChild variant="outline" className="h-10">
                <Link href={`/payments/new?customer=${id}`}>
                  <Wallet /> Record payment
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" className="h-10">
              <Link href={`/customers/${id}/statement`}>
                <Receipt /> Statement
              </Link>
            </Button>
            {session.can("catalog.customers", "edit") ? (
              <Button asChild className="h-10">
                <Link href={`/customers/${id}/edit`}>
                  <Pencil /> Change
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <Tiles
        tiles={[
          { label: "Owes now", value: money(b?.outstanding ?? 0, "TZS"), sub: `${b?.open_invoices ?? 0} open invoices`, tone: (b?.outstanding ?? 0) > 0 ? "warning" : undefined },
          { label: "Overdue", value: money(b?.overdue ?? 0, "TZS"), tone: (b?.overdue ?? 0) > 0 ? "danger" : undefined },
          { label: "Credit (advances, overpaid, credit notes)", value: money(b?.credit ?? 0, "TZS"), sub: "Used on the next invoice", tone: (b?.credit ?? 0) > 0 ? "success" : undefined },
          { label: "Payment terms", value: `${cust.terms_days} days`, sub: b?.last_payment ? `Last payment ${b.last_payment}` : "No payment yet" },
        ]}
      />
      <Tabs defaultValue="documents" className="space-y-4">
        <TabsList>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="details">Details and contacts</TabsTrigger>
        </TabsList>
        <TabsContent value="documents">
          <RecordTable
            rows={docRows}
            hrefKey="href"
            dateFilter={false}
            searchKeys={["number", "kind"]}
            statusKey="shown"
            exportName={`documents-${cust.name}`}
            emptyTitle="No documents yet"
            columns={[
              { key: "issue_date", header: "Date", kind: "date" },
              { key: "kind", header: "Document" },
              { key: "number", header: "Number", kind: "strong" },
              { key: "total", header: "Total", kind: "money" },
              { key: "balance", header: "Balance", kind: "money" },
              { key: "shown", header: "Status", kind: "status" },
            ]}
          />
        </TabsContent>
        <TabsContent value="payments">
          <RecordTable
            rows={(pays ?? []) as Record<string, unknown>[]}
            hrefBase="/payments"
            dateFilter={false}
            statusKey="status"
            exportName={`payments-${cust.name}`}
            emptyTitle="No payments yet"
            columns={[
              { key: "payment_date", header: "Date", kind: "date" },
              { key: "receipt_number", header: "Receipt", kind: "strong" },
              { key: "method", header: "Method" },
              { key: "reference", header: "Reference" },
              { key: "amount", header: "Amount", kind: "money" },
              { key: "unallocated", header: "Not yet used", kind: "money" },
              { key: "status", header: "Status", kind: "status" },
            ]}
          />
        </TabsContent>
        <TabsContent value="details" className="grid gap-4 lg:grid-cols-2">
          <dl className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2 rounded-xl border bg-card p-5 text-sm">
            {[
              ["Email", cust.email],
              ["Phone", cust.phone],
              ["Address", [cust.address, cust.city].filter(Boolean).join(", ")],
              ["VRN", cust.vrn],
              ["Currency", cust.currency],
              ["Credit limit", cust.credit_limit ? money(cust.credit_limit, cust.currency) : "None"],
              ["Notes", cust.notes],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v || "—"}</dd>
              </div>
            ))}
          </dl>
          <div className="space-y-2 rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Contacts</h2>
            {((contacts ?? []) as { id: string; name: string; position: string | null; email: string | null; phone: string | null; is_billing: boolean }[]).map((k) => (
              <div key={k.id} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">
                  {k.name} {k.position ? <span className="font-normal text-muted-foreground">· {k.position}</span> : null}
                </p>
                <p className="text-muted-foreground">{[k.email, k.phone].filter(Boolean).join(" · ") || "No email or phone"}</p>
                {k.is_billing ? <p className="mt-1 text-xs text-success">Gets documents</p> : null}
              </div>
            ))}
            {!contacts?.length ? <p className="text-sm text-muted-foreground">No contacts.</p> : null}
            {session.can("catalog.customers", "delete") ? <DeleteCustomerButton id={id} name={cust.name} /> : null}
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
