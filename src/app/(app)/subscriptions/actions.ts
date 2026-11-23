"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { rpc } from "@/lib/rpc";
import { friendly, type ActionResult } from "@/lib/actions";
import { dispatchWebhooks } from "@/lib/api/webhooks";

const refresh = (id?: string) => {
  revalidatePath("/subscriptions");
  revalidatePath("/subscriptions/packages");
  if (id) revalidatePath(`/subscriptions/${id}`);
};
const blank = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
const webhooksSoon = () => after(() => dispatchWebhooks(25).catch(() => undefined));

const packageSchema = z.object({
  project_id: z.string().uuid("Choose the project"),
  code: z.string().max(40).optional(),
  name: z.string().trim().min(2, "Give the package a name").max(120),
  description: z.string().max(500).optional(),
  currency: z.enum(["TZS", "USD"]),
  price_month: z.coerce.number().min(0, "The price cannot be negative"),
  price_quarter: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
  price_year: z.union([z.literal(""), z.coerce.number().min(0)]).optional(),
  units_included: z.coerce.number().int().min(0),
  unit_name: z.string().trim().min(1).max(30),
  extra_unit_price_month: z.coerce.number().min(0),
  vat_rate: z.coerce.number().min(0).max(100),
  trial_days: z.coerce.number().int().min(0).max(365),
  active: z.boolean(),
});
export type PackageInput = z.input<typeof packageSchema>;

export async function savePackage(id: string | null, values: PackageInput): Promise<ActionResult<{ id: string }>> {
  const parsed = packageSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form" };
  const v = parsed.data;
  const row = { ...v, code: blank(v.code), description: blank(v.description), price_quarter: v.price_quarter === "" || v.price_quarter === undefined ? null : v.price_quarter, price_year: v.price_year === "" || v.price_year === undefined ? null : v.price_year };
  const supabase = await createClient();
  const { data, error } = id ? await supabase.from("packages").update(row).eq("id", id).select("id").single() : await supabase.from("packages").insert(row).select("id").single();
  if (error) return friendly(error);
  refresh();
  return { ok: true, data: { id: (data as { id: string }).id } };
}

export type StartInput = { customer_id: string; package_id: string; cycle: "monthly" | "quarterly" | "yearly"; quantity: number; start_date: string; trial: boolean; billing_emails: string[]; billing_phones: string[]; auto_invoice: boolean; notes?: string };

export async function startSubscription(values: StartInput): Promise<ActionResult<{ id: string }>> {
  if (!values.customer_id) return { ok: false, error: "Choose the customer" };
  if (!values.package_id) return { ok: false, error: "Choose the package" };
  const res = await rpc<string>("start_subscription", { p: values });
  if (!res.ok) return res;
  refresh();
  return { ok: true, data: { id: res.data } };
}

export type ChangeInput = { package_id: string; quantity: number; cycle: "monthly" | "quarterly" | "yearly"; prorate: boolean; auto_invoice: boolean; billing_emails: string[]; billing_phones: string[]; notes?: string };

export async function changeSubscription(id: string, values: ChangeInput): Promise<ActionResult<{ document_id: string | null; proration: number | null }>> {
  const res = await rpc<{ document_id: string | null; proration: number | null }>("change_subscription", { p_id: id, p: values });
  if (!res.ok) return res;
  webhooksSoon();
  refresh(id);
  return res;
}

export async function cancelSubscription(id: string, atPeriodEnd: boolean): Promise<ActionResult> {
  const res = await rpc("cancel_subscription", { p_id: id, p_at_period_end: atPeriodEnd });
  if (!res.ok) return res;
  webhooksSoon();
  refresh(id);
  return { ok: true, data: null };
}

export async function resumeSubscription(id: string): Promise<ActionResult> {
  const res = await rpc("resume_subscription", { p_id: id });
  if (!res.ok) return res;
  webhooksSoon();
  refresh(id);
  return { ok: true, data: null };
}

export async function deletePackage(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { count } = await supabase.from("subscriptions").select("id", { count: "exact", head: true }).eq("package_id", id).neq("status", "cancelled");
  if (count) return { ok: false, error: "Subscriptions use this package. Turn it off instead (it stays on their invoices)." };
  const res = await rpc("soft_delete", { p_table: "packages", p_id: id });
  if (!res.ok) return res;
  refresh();
  return { ok: true, data: null };
}
