import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EditorCustomer, EditorProduct } from "@/components/sales/document-editor";

/** What the document editor picks from: customers, products, projects, the company's defaults. */
export async function loadEditorOptions(supabase: SupabaseClient) {
  const [{ data: customers }, { data: products }, { data: settings }, { data: company }] = await Promise.all([
    supabase.from("customers").select("id, name, currency, terms_days, tin").is("deleted_at", null).order("name").limit(5000),
    supabase.from("products").select("id, code, name, description, unit, unit_price, currency, vat_rate").is("deleted_at", null).eq("active", true).order("name"),
    supabase.rpc("company_settings"),
    supabase.from("companies").select("vat_rate, vat_enabled").maybeSingle(),
  ]);
  const s = (settings ?? {}) as { terms?: Record<string, string> };
  return {
    customers: (customers ?? []) as EditorCustomer[],
    products: (products ?? []) as EditorProduct[],
    terms: s.terms ?? {},
    /** The rate new documents get: the company rate when VAT is on, 0 when it is off. */
    vat: (company as { vat_enabled?: boolean } | null)?.vat_enabled === false ? 0 : Number((company as { vat_rate?: number } | null)?.vat_rate ?? 18),
  };
}
