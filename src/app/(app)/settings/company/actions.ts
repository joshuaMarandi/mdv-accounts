"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendly, type ActionResult } from "@/lib/actions";
import { getSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { logoPath } from "@/lib/logo";
import { logoUrlFor } from "@/lib/branding";
import { rpc } from "@/lib/rpc";

const schema = z.object({
  name: z.string().trim().min(1, "Enter the name"),
  legal_name: z.string().trim().optional(),
  tin: z.string().trim().optional(),
  vrn: z.string().trim().optional(),
  address: z.string().trim().optional(),
  po_box: z.string().trim().max(40).optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]).optional(),
  website: z.string().trim().optional(),
  base_currency: z.enum(["TZS", "USD"]),
  vat_rate: z.coerce.number().min(0).max(100),
  vat_enabled: z.boolean(),
});
export type CompanyValues = z.input<typeof schema>;

export async function saveCompany(id: string, values: CompanyValues): Promise<ActionResult> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  const blank = (s: string | undefined) => (s && s.length ? s : null);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("companies")
    .update({
      name: v.name,
      legal_name: blank(v.legal_name),
      tin: blank(v.tin),
      vrn: blank(v.vrn),
      address: blank(v.address),
      po_box: blank(v.po_box?.replace(/^(p\.?\s*o\.?\s*)?box\s*/i, "")),
      city: blank(v.city),
      country: blank(v.country) ?? "Tanzania",
      phone: blank(v.phone),
      email: blank(v.email),
      website: blank(v.website),
      base_currency: v.base_currency,
      vat_rate: v.vat_rate,
      vat_enabled: v.vat_enabled,
    })
    .eq("id", id)
    .select("id");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to change the company details." };
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

const docSchema = z.object({
  payment_details: z.string().max(2000),
  terms: z.object({ quotation: z.string().max(2000), invoice: z.string().max(2000), delivery_note: z.string().max(2000), credit_note: z.string().max(2000) }),
  prefixes: z.object({ quotation: z.string().regex(/^[A-Z0-9]{1,6}$/, "Prefixes: 1 to 6 capital letters or digits"), invoice: z.string().regex(/^[A-Z0-9]{1,6}$/), delivery_note: z.string().regex(/^[A-Z0-9]{1,6}$/), credit_note: z.string().regex(/^[A-Z0-9]{1,6}$/), receipt: z.string().regex(/^[A-Z0-9]{1,6}$/) }),
  quotation_valid_days: z.number().transform(() => 7),
  expense_approval_limit: z.number().min(0),
});

/** Payment details, default terms, number prefixes, quotation validity, expense approval limit. */
export async function saveDocumentSettings(values: z.input<typeof docSchema>): Promise<ActionResult> {
  const parsed = docSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the settings." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_company_settings", { p_patch: parsed.data });
  if (error) return friendly(error);
  revalidatePath("/settings/company");
  return { ok: true, data: null };
}

/** Checks the caller may change the company details, using their own client (row security). */
async function companyEditor(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.company || session.company.id !== id || !session.can("settings.company", "edit")) return { ok: false, error: "You do not have permission to change the company details." };
  return { ok: true };
}

/** Uploads the company logo (a PNG made in the browser, at most 2 MB) to file storage and uses it everywhere. */
export async function uploadLogo(id: string, form: FormData): Promise<ActionResult<string>> {
  const can = await companyEditor(id);
  if (!can.ok) return can;
  const file = form.get("logo");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose an image." };
  if (file.type !== "image/png") return { ok: false, error: "The logo must be a PNG image." };
  if (file.size > 2 * 1024 * 1024) return { ok: false, error: "The logo must be under 2 MB." };
  const admin = createAdminClient();
  const { error: upErr } = await admin.storage.from("files").upload(logoPath(id), file, { contentType: "image/png", upsert: true, cacheControl: "60" });
  if (upErr) return { ok: false, error: `The logo could not be stored: ${upErr.message}` };
  const url = logoUrlFor(id, Date.now())!;
  const supabase = await createClient();
  const { error } = await supabase.from("companies").update({ logo_url: url }).eq("id", id);
  if (error) return friendly(error);
  revalidatePath("/", "layout");
  return { ok: true, data: url };
}

/** Removes the company logo: documents and emails go back to the name alone. */
export async function removeLogo(id: string): Promise<ActionResult> {
  const can = await companyEditor(id);
  if (!can.ok) return can;
  await createAdminClient().storage.from("files").remove([logoPath(id)]);
  const supabase = await createClient();
  const { error } = await supabase.from("companies").update({ logo_url: null }).eq("id", id);
  if (error) return friendly(error);
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

const SIGNATURE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/**
 * The director's signature (drawn or uploaded, a PNG) and name. It is the only signature on documents:
 * every quotation, proforma invoice and invoice pulls it from here.
 */
/** The company seal (muhuri), a PNG data URL, or null to remove it. */
export async function saveCompanySeal(image: string | null): Promise<ActionResult> {
  if (image !== null) {
    if (!SIGNATURE.test(image)) return { ok: false, error: "The seal must be a PNG image." };
    if (image.length > 1_300_000) return { ok: false, error: "The seal image is too large. Use a smaller picture." };
  }
  const res = await rpc("set_company_seal", { p_image: image });
  if (!res.ok) return res;
  revalidatePath("/settings/company");
  revalidatePath("/sales", "layout");
  return { ok: true, data: null };
}

export async function saveDirectorSignature(name: string, image: string | null): Promise<ActionResult> {
  if (image !== null) {
    if (!SIGNATURE.test(image)) return { ok: false, error: "The signature must be a PNG image." };
    if (image.length > 400_000) return { ok: false, error: "The signature image is too large. Draw it again or use a smaller picture." };
  }
  const res = await rpc("set_director_signature", { p_name: name.trim() || null, p_image: image });
  if (!res.ok) return res;
  revalidatePath("/settings/company");
  revalidatePath("/sales", "layout");
  return { ok: true, data: null };
}
