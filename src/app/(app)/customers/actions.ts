"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { friendly, type ActionResult } from "@/lib/actions";
import { CONTACT_DOCUMENTS } from "@/lib/contacts";

const contact = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Each contact needs a name"),
  position: z.string().trim().optional(),
  email: z.union([z.literal(""), z.string().trim().email("A contact email is not valid")]).optional(),
  phone: z.string().trim().optional(),
  receives_email: z.boolean(),
  documents: z.array(z.enum(CONTACT_DOCUMENTS)),
});
export type ContactValues = z.input<typeof contact>;
const schema = z.object({
  kind: z.enum(["company", "person"]),
  name: z.string().trim().min(2, "Enter the customer's name"),
  tin: z.string().trim().optional(),
  vrn: z.string().trim().optional(),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address")]).optional(),
  phone: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  currency: z.enum(["TZS", "USD"]),
  terms_days: z.coerce.number().int().min(0).max(365),
  credit_limit: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
  language: z.enum(["en", "sw"]),
  notes: z.string().trim().optional(),
});
export type CustomerValues = z.input<typeof schema>;

const blank = (s: string | undefined | null) => (s && String(s).length ? String(s) : null);

/** Adds (no id) or changes a customer. Contacts are kept in their own dialog (saveContacts). */
export async function saveCustomer(id: string | null, values: CustomerValues): Promise<ActionResult<{ id: string }>> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  const supabase = await createClient();
  const row = {
    kind: v.kind, name: v.name, tin: blank(v.tin), vrn: blank(v.vrn), email: blank(v.email), phone: blank(v.phone), address: blank(v.address), city: blank(v.city),
    country: blank(v.country) ?? "Tanzania", currency: v.currency, terms_days: v.terms_days, credit_limit: v.credit_limit === "" || v.credit_limit === undefined ? null : v.credit_limit,
    language: v.language, notes: blank(v.notes),
  };
  let customerId = id;
  if (id) {
    const { data, error } = await supabase.from("customers").update(row).eq("id", id).select("id");
    if (error) return friendly(error);
    if (!data?.length) return { ok: false, error: "You do not have permission to change this customer." };
  } else {
    const { data, error } = await supabase.from("customers").insert(row).select("id").single();
    if (error) return friendly(error);
    customerId = (data as { id: string }).id;
  }
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: { id: customerId! } };
}

/**
 * A company customer's contact people, each with their own email settings: whether they get emails, and
 * which documents. Kept ones are updated, new ones added, the ones taken off deleted (soft).
 */
export async function saveContacts(customerId: string, contacts: ContactValues[]): Promise<ActionResult> {
  const parsed = z.array(contact).safeParse(contacts);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the contacts." };
  const list = parsed.data;
  const wrong = list.find((c) => c.receives_email && !c.email);
  if (wrong) return { ok: false, error: `${wrong.name} gets emails but has no email address.` };
  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase.from("customer_contacts").select("id").eq("customer_id", customerId).is("deleted_at", null);
  if (readErr) return friendly(readErr);
  const keep = new Set(list.map((c) => c.id).filter(Boolean));
  for (const c of (existing ?? []) as { id: string }[]) {
    if (!keep.has(c.id)) {
      const r = await rpc("soft_delete", { p_table: "customer_contacts", p_id: c.id });
      if (!r.ok) return r;
    }
  }
  for (const c of list) {
    const row = { name: c.name, position: blank(c.position), email: blank(c.email)?.toLowerCase() ?? null, phone: blank(c.phone), receives_email: c.receives_email, is_billing: c.receives_email, documents: c.documents };
    const { error } = c.id ? await supabase.from("customer_contacts").update(row).eq("id", c.id) : await supabase.from("customer_contacts").insert({ ...row, customer_id: customerId });
    if (error) return friendly(error);
  }
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: null };
}

export async function deleteCustomer(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { count } = await supabase.from("documents").select("id", { count: "exact", head: true }).eq("customer_id", id);
  if ((count ?? 0) > 0) return { ok: false, error: "This customer has documents. Keep the customer for the records." };
  const res = await rpc("soft_delete", { p_table: "customers", p_id: id });
  if (!res.ok) return res;
  revalidatePath("/customers");
  return { ok: true, data: null };
}
