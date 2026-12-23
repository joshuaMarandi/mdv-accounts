"use server";

import { getSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadEditorOptions } from "@/lib/data/editor";
import { KINDS, slugFor } from "@/lib/sales";
import { todayISO } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions";
import type { EditorCustomer, EditorProduct } from "@/components/sales/document-editor";
import type { DocInput, LineInput } from "./actions";

export type EditorData = {
  initial: DocInput;
  initialLines: LineInput[];
  customers: EditorCustomer[];
  products: EditorProduct[];
  projects: { id: string; code: string; name: string }[];
  vatRate: number;
};

/** What the editor sheet needs: a new draft (optionally for a customer), or an existing draft. */
export async function editorData(type: string, id: string | null, customerId?: string | null): Promise<ActionResult<EditorData>> {
  const session = await getSession();
  const kind = KINDS[slugFor(type)];
  if (!session?.company || !kind || kind.type !== type) return { ok: false, error: "Not found." };
  if (!session.can(kind.resource, "create") && !session.can(kind.resource, "edit")) return { ok: false, error: "You do not have permission to do that." };
  const supabase = await createClient();
  const opts = await loadEditorOptions(supabase);
  const base = { customers: opts.customers, products: opts.products, projects: session.projects };
  if (!id) {
    const customer = opts.customers.find((c) => c.id === customerId);
    return {
      ok: true,
      data: {
        ...base,
        vatRate: opts.vat,
        initialLines: [],
        initial: { type, customer_id: customer?.id ?? "", project_id: session.projects[0]?.id ?? null, issue_date: todayISO(), currency: customer?.currency ?? "TZS", fx_rate: 1, prices_include_vat: false, discount_pct: 0, terms: opts.terms[type] ?? "" },
      },
    };
  }
  const [{ data: d }, { data: lines }] = await Promise.all([
    supabase.from("documents").select("*").eq("id", id).maybeSingle(),
    supabase.from("document_lines").select("product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate").eq("document_id", id).is("deleted_at", null).order("seq"),
  ]);
  const doc = d as (Record<string, unknown> & DocInput & { status: string; vat_rate: number | null }) | null;
  if (!doc || doc.type !== type) return { ok: false, error: "Not found." };
  if (doc.status !== "draft") return { ok: false, error: "Only drafts can be changed." };
  return {
    ok: true,
    data: {
      ...base,
      // A draft made from another document keeps that document's VAT rate; others follow the setting.
      vatRate: doc.source_document_id ? Number(doc.vat_rate ?? opts.vat) : opts.vat,
      initialLines: (lines ?? []) as LineInput[],
      initial: {
        type,
        customer_id: doc.customer_id,
        project_id: doc.project_id,
        issue_date: doc.issue_date,
        due_date: doc.due_date,
        valid_until: doc.valid_until,
        currency: doc.currency,
        fx_rate: doc.fx_rate,
        prices_include_vat: false,
        discount_pct: Number(doc.discount_pct ?? 0),
        reference: doc.reference,
        subject: doc.subject,
        terms: doc.terms,
        internal_note: doc.internal_note,
        credit_reason: doc.credit_reason,
        source_document_id: doc.source_document_id,
      },
    },
  };
}
