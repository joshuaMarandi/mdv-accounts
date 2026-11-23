import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { DocumentEditor } from "@/components/sales/document-editor";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadEditorOptions } from "@/lib/data/editor";
import { isKind, KINDS } from "@/lib/sales";
import { todayISO } from "@/lib/utils";

/** A new draft. Opened from a customer, the customer is filled in. Credit notes are made from their invoice. */
export default async function NewDocumentPage({ params, searchParams }: PageProps<"/sales/[kind]/new">) {
  const { kind: slug } = await params;
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  const session = await requirePermission(kind.resource, "create");
  if (kind.type === "credit_note") {
    return (
      <>
        <PageHeader title="New credit note" />
        <div className="mx-auto max-w-lg rounded-xl border bg-card p-6 text-center">
          <p>A credit note corrects an invoice. Open the invoice and choose “Credit note”.</p>
          <Button asChild className="mt-4">
            <Link href="/sales/invoices">Go to invoices</Link>
          </Button>
        </div>
      </>
    );
  }
  const sp = await searchParams;
  const supabase = await createClient();
  const opts = await loadEditorOptions(supabase);
  const customerId = typeof sp.customer === "string" ? sp.customer : "";
  const customer = opts.customers.find((c) => c.id === customerId);
  const general = session.projects[0]?.id ?? null;
  return (
    <>
      <PageHeader title={`New ${kind.label.toLowerCase()}`} description="Saved as a draft first; it is numbered when you send it." />
      <DocumentEditor
        id={null}
        type={kind.type}
        initial={{ type: kind.type, customer_id: customer?.id ?? "", project_id: general, issue_date: todayISO(), currency: customer?.currency ?? "TZS", fx_rate: 1, prices_include_vat: false, terms: opts.terms[kind.type] ?? "" }}
        initialLines={[]}
        customers={opts.customers}
        products={opts.products}
        projects={session.projects}
        defaultVat={opts.vat}
      />
    </>
  );
}
