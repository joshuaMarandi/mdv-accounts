"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { friendly, type ActionResult } from "@/lib/actions";

const schema = z.object({
  name: z.string().trim().min(1, "Enter the name"),
  legal_name: z.string().trim().optional(),
  tin: z.string().trim().optional(),
  vrn: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]).optional(),
  website: z.string().trim().optional(),
  base_currency: z.enum(["TZS", "USD"]),
  vat_rate: z.coerce.number().min(0).max(100),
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
      city: blank(v.city),
      country: blank(v.country) ?? "Tanzania",
      phone: blank(v.phone),
      email: blank(v.email),
      website: blank(v.website),
      base_currency: v.base_currency,
      vat_rate: v.vat_rate,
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
  quotation_valid_days: z.number().int().min(1).max(365),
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
