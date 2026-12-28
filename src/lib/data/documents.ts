import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocData } from "@/lib/pdf/documents";

/** Everything a document prints, read with the caller's own client (row security applies). */
export async function loadDocData(supabase: SupabaseClient, id: string, base: string | null): Promise<(DocData & { raw: Record<string, unknown> }) | null> {
  const { data: d } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
  if (!d) return null;
  const doc = d as Record<string, unknown> & DocData["document"] & { customer_id: string; project_id: string; source_document_id: string | null; company_id: string; public_token: string | null; };
  const [{ data: lines }, { data: customer }, { data: project }, { data: company }, source, { data: signer }] = await Promise.all([
    supabase.from("document_lines").select("*").eq("document_id", id).is("deleted_at", null).order("seq"),
    supabase.from("customers").select("name, tin, vrn, address, city, email, phone").eq("id", doc.customer_id).maybeSingle(),
    supabase.from("projects").select("id, code, name, logo_url").eq("id", doc.project_id).maybeSingle(),
    supabase.from("companies").select("id, name, legal_name, tin, vrn, address, po_box, city, country, phone, email, website, logo_url, settings").eq("id", doc.company_id).maybeSingle(),
    doc.source_document_id ? supabase.from("documents").select("type, number").eq("id", doc.source_document_id).maybeSingle() : Promise.resolve({ data: null }),
    // The one signature on documents: the director's, from the company settings.
    supabase.from("company_director").select("name, signature_image, seal_image").eq("company_id", doc.company_id).maybeSingle(),
  ]);
  const sg = signer as { name: string | null; signature_image: string | null; seal_image: string | null } | null;
  const { settings, ...co } = (company ?? {}) as DocData["company"] & { settings?: { payment_details?: string } };
  const s = settings ?? {};
  const pr = project as { id: string; code: string; name: string; logo_url: string | null } | null;
  return {
    raw: doc,
    document: doc,
    lines: (lines ?? []) as DocData["lines"],
    customer: (customer ?? { name: "", tin: null, vrn: null, address: null, city: null, email: null, phone: null }) as DocData["customer"],
    project: pr ? { code: pr.code, name: pr.name } : null,
    company: withProjectLogo({ ...(co as DocData["company"]), payment_details: s.payment_details ?? null }, pr),
    source: (source.data ?? null) as DocData["source"],
    // The company seal: next to the signature on invoices, under the items on delivery notes.
    signer: sg ? { name: sg.name, job_title: null, signature: sg.signature_image, signed_at: null, seal: doc.type === "invoice" || doc.type === "delivery_note" ? sg.seal_image : null } : null,
    publicUrl: doc.public_token && base ? `${base}/p/${doc.public_token}` : null,
  };
}

/** The public view (no sign-in) by token, in the same shape. */
export function docDataFromPublic(p: Record<string, unknown>, base: string | null, token: string): DocData {
  const company = p.company as DocData["company"] & { payment_details?: string | null };
  const pr = (p.project ?? null) as { id?: string; code: string; name: string; logo_url?: string | null } | null;
  return {
    document: p.document as DocData["document"],
    lines: p.lines as DocData["lines"],
    customer: p.customer as DocData["customer"],
    project: pr ? { code: pr.code, name: pr.name } : null,
    source: (p.source ?? null) as DocData["source"],
    company: withProjectLogo({ ...company, payment_details: company.payment_details ?? null }, pr),
    signer: (p.signer ?? null) as DocData["signer"],
    publicUrl: base ? `${base}/p/${token}` : null,
  };
}

/** A project with its own logo puts it on its documents in place of the company logo. */
function withProjectLogo(company: DocData["company"], project: { id?: string; logo_url?: string | null } | null): DocData["company"] {
  if (!project?.id || !project.logo_url) return company;
  return { ...company, logo_url: project.logo_url, logo_project_id: project.id };
}
