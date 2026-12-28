import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { companyAddressLine } from "@/lib/document-text";

/**
 * The company's name from its details in the settings (the legal name, else the short name): shown under
 * the app name on the landing and sign-in pages, and in the email sender name. The main company is the
 * first one that is not an API sandbox.
 */
export const companyDisplayName = cache(async (companyId?: string | null): Promise<string> => {
  try {
    const admin = createAdminClient();
    const q = admin.from("companies").select("name, legal_name");
    const { data } = companyId
      ? await q.eq("id", companyId).maybeSingle()
      : await q.is("settings->sandbox_of", null).order("created_at").limit(1).maybeSingle();
    const c = data as { name: string; legal_name: string | null } | null;
    return c?.legal_name?.trim() || c?.name?.trim() || "MDV";
  } catch {
    return "MDV";
  }
});

type Contact = Record<"address" | "po_box" | "city" | "country" | "phone" | "email" | "website" | "tin", string | null>;

/** The company's contact details from the settings (address, phone, info email, website, TIN). */
export const companyContact = cache(async (companyId?: string | null): Promise<Contact | null> => {
  try {
    const admin = createAdminClient();
    const q = admin.from("companies").select("address, po_box, city, country, phone, email, website, tin");
    const { data } = companyId
      ? await q.eq("id", companyId).maybeSingle()
      : await q.is("settings->sandbox_of", null).order("created_at").limit(1).maybeSingle();
    return (data as Contact | null) ?? null;
  } catch {
    return null;
  }
});

/** The contact lines under the company name in the email header: address, phone and email, TIN. */
export async function companyContactLines(companyId?: string | null): Promise<string[]> {
  const c = await companyContact(companyId);
  if (!c) return [];
  return [
    companyAddressLine(c),
    [c.phone, c.email, c.website].filter(Boolean).join("  |  "),
    c.tin ? `TIN ${c.tin}` : "",
  ].filter(Boolean);
}
