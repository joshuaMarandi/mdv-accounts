"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { friendly, type ActionResult } from "@/lib/actions";

const schema = z.object({
  code: z.string().trim().optional(),
  name: z.string().trim().min(1, "Enter the name"),
  description: z.string().trim().optional(),
  unit: z.string().trim().min(1),
  unit_price: z.coerce.number().min(0, "The price cannot be negative"),
  currency: z.enum(["TZS", "USD"]),
  vat_rate: z.coerce.number().min(0).max(100),
  project_id: z.string().uuid().nullable().optional(),
  active: z.boolean(),
});
export type ProductValues = z.input<typeof schema>;

export async function saveProduct(id: string | null, values: ProductValues): Promise<ActionResult> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;
  const row = { ...v, code: v.code || null, description: v.description || null, project_id: v.project_id || null };
  const supabase = await createClient();
  const { data, error } = id ? await supabase.from("products").update(row).eq("id", id).select("id") : await supabase.from("products").insert(row).select("id");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to change products." };
  revalidatePath("/products");
  return { ok: true, data: null };
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  const res = await rpc("soft_delete", { p_table: "products", p_id: id });
  if (!res.ok) return res;
  revalidatePath("/products");
  return { ok: true, data: null };
}
