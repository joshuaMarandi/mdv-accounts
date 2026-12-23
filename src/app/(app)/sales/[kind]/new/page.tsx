import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { isKind, KINDS } from "@/lib/sales";

/** A new draft opens in the side sheet on the list (the customer filled in when given). Credit notes are made from their invoice. */
export default async function NewDocumentPage({ params, searchParams }: PageProps<"/sales/[kind]/new">) {
  const { kind: slug } = await params;
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  await requirePermission(kind.resource, "create");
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
  const customer = typeof sp.customer === "string" ? `&customer=${encodeURIComponent(sp.customer)}` : "";
  redirect(`/sales/${slug}?new=1${customer}`);
}
