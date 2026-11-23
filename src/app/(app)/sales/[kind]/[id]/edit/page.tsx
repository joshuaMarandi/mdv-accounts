import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { DocumentEditor } from "@/components/sales/document-editor";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadEditorOptions } from "@/lib/data/editor";
import { isKind, KINDS } from "@/lib/sales";
import type { DocInput, LineInput } from "../../../actions";

/** Change a draft (a sent document is fixed: it shows instead). */
export default async function EditDocumentPage({ params }: PageProps<"/sales/[kind]/[id]/edit">) {
  const { kind: slug, id } = await params;
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  const session = await requirePermission(kind.resource, "view");
  const supabase = await createClient();
  const [{ data: d }, { data: lines }, opts] = await Promise.all([
    supabase.from("documents").select("*").eq("id", id).maybeSingle(),
    supabase.from("document_lines").select("product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate").eq("document_id", id).is("deleted_at", null).order("seq"),
    loadEditorOptions(supabase),
  ]);
  if (!d) notFound();
  const doc = d as Record<string, unknown> & DocInput & { status: string; number: string | null };
  if (doc.status !== "draft") redirect(`/sales/${slug}/${id}`);
  if (!session.can(kind.resource, "edit") && !session.can(kind.resource, "create")) redirect(`/sales/${slug}/${id}`);
  return (
    <>
      <PageHeader title={`Change draft ${kind.label.toLowerCase()}`} />
      <DocumentEditor
        id={id}
        type={kind.type}
        initial={{
          type: kind.type,
          customer_id: doc.customer_id,
          project_id: doc.project_id,
          issue_date: doc.issue_date,
          due_date: doc.due_date,
          valid_until: doc.valid_until,
          currency: doc.currency,
          fx_rate: doc.fx_rate,
          prices_include_vat: doc.prices_include_vat,
          reference: doc.reference,
          subject: doc.subject,
          notes: doc.notes,
          terms: doc.terms,
          internal_note: doc.internal_note,
          credit_reason: doc.credit_reason,
          source_document_id: doc.source_document_id,
        }}
        initialLines={(lines ?? []) as LineInput[]}
        customers={opts.customers}
        products={opts.products}
        projects={session.projects}
        defaultVat={opts.vat}
      />
    </>
  );
}
