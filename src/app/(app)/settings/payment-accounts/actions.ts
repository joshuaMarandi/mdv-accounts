"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { rpc } from "@/lib/rpc";
import type { ActionResult } from "@/lib/actions";

const schema = z.object({
  name: z.string().trim().min(2, "Enter the account name, for example CRDB Bank"),
  kind: z.enum(["bank", "mobile_money", "cash"]),
  account_name: z.string().trim().max(120).optional(),
  number: z.string().trim().max(60).optional(),
  currency: z.enum(["TZS", "USD"]),
  active: z.boolean(),
  is_default: z.boolean(),
});
export type PaymentAccountValues = z.input<typeof schema>;

const refresh = () => {
  for (const p of ["/settings/payment-accounts", "/payments/new", "/funds/accounts"]) revalidatePath(p);
};

/** Adds or changes a payment account. The database keeps one default and checks who may do it. */
export async function savePaymentAccount(id: string | null, values: PaymentAccountValues): Promise<ActionResult<string>> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const res = await rpc<string>("save_payment_account", { p_id: id, p: parsed.data });
  if (!res.ok) return res;
  refresh();
  return res;
}

/** Turns an account on or off, or makes it the default, keeping everything else. */
export async function setPaymentAccount(id: string, values: PaymentAccountValues, change: Partial<Pick<PaymentAccountValues, "active" | "is_default">>): Promise<ActionResult<string>> {
  return savePaymentAccount(id, { ...values, ...change });
}

/** Removes an account that has never been used; one with payments can only be made inactive. */
export async function removePaymentAccount(id: string): Promise<ActionResult> {
  const res = await rpc("remove_payment_account", { p_id: id });
  if (!res.ok) return res;
  refresh();
  return { ok: true, data: null };
}
