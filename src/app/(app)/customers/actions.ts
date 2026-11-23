"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { friendly, type ActionResult } from "@/lib/actions";

const contact = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Each contact needs a name"), position: z.string().trim().optional(), email: z.union([z.literal(""), z.string().trim().email("A contact email is not valid")]).optional(), phone: z.string().trim().optional(), is_billing: z.boolean() });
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
  contacts: z.array(contact),
});
export type CustomerValues = z.input<typeof schema>;

const blank = (s: string | undefined | null) => (s && String(s).length ? String(s) : null);

/** Adds (no id) or changes a customer and their contacts. */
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
  // Contacts: update the kept ones, add the new ones, delete the ones taken off.
  const { data: existing } = await supabase.from("customer_contacts").select("id").eq("customer_id", customerId!);
  const keep = new Set(v.contacts.map((c) => c.id).filter(Boolean));
  for (const c of (existing ?? []) as { id: string }[]) {
    if (!keep.has(c.id)) {
      const r = await rpc("soft_delete", { p_table: "customer_contacts", p_id: c.id });
      if (!r.ok) return r;
    }
  }
  for (const c of v.contacts) {
    const r = { name: c.name, position: blank(c.position), email: blank(c.email), phone: blank(c.phone), is_billing: c.is_billing };
    const { error } = c.id ? await supabase.from("customer_contacts").update(r).eq("id", c.id) : await supabase.from("customer_contacts").insert({ ...r, customer_id: customerId });
    if (error) return friendly(error);
  }
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, data: { id: customerId! } };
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
