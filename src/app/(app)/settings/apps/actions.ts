"use server";

import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/auth/session";
import { hashKey } from "@/lib/api/server";
import { dispatchWebhooks } from "@/lib/api/webhooks";
import { friendly, type ActionResult } from "@/lib/actions";

const refresh = () => revalidatePath("/settings/apps");
const BASE62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const random62 = (n: number) => Array.from(randomBytes(n), (b) => BASE62[b % 62]).join("");

const webhookUrl = z
  .string()
  .trim()
  .refine((u) => u === "" || /^https:\/\/[^\s]+$/i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(u), "The webhook address must start with https://")
  .optional();

const appSchema = z.object({
  name: z.string().trim().min(2, "Give the app a name").max(80),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,20}$/, "Short name: 2 to 20 letters, numbers or _ (fms, dereva, ukaguzi)"),
  project_id: z.string().uuid("Choose the project its sales belong to"),
  webhook_url: webhookUrl,
});

async function guard(action: "view" | "create" | "edit") {
  const session = await requireSession();
  if (!session.can("settings.apps", action)) throw new Error("You do not have permission to manage connected apps.");
  return session;
}

async function ownApp(companyId: string, appId: string) {
  const { data } = await createAdminClient().from("connected_apps").select("id, slug, name").eq("id", appId).eq("company_id", companyId).is("deleted_at", null).maybeSingle();
  if (!data) throw new Error("App not found.");
  return data as { id: string; slug: string; name: string };
}

const run = async <T,>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> => {
  try {
    return await fn();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
};

/**
 * Connects an app: the app record, its two acting users (one live, one in the sandbox for test keys;
 * they never sign in), and the webhook secret. Returns the secret to give the app.
 */
export async function createApp(values: z.input<typeof appSchema>): Promise<ActionResult<{ id: string; secret: string }>> {
  return run(async () => {
    const session = await guard("create");
    const parsed = appSchema.safeParse(values);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
    const v = parsed.data;
    const admin = createAdminClient();
    const companyId = session.company!.id;
    const { data: app, error } = await admin
      .from("connected_apps")
      .insert({ company_id: companyId, name: v.name, slug: v.slug, project_id: v.project_id, webhook_url: v.webhook_url || null, created_by: session.profile.id })
      .select("id, webhook_secret")
      .single();
    if (error) return error.code === "23505" ? { ok: false, error: `An app called ${v.slug} is already connected.` } : friendly(error);
    const a = app as { id: string; webhook_secret: string };
    const users: string[] = [];
    for (const kind of ["live", "test"] as const) {
      const { data: u, error: uErr } = await admin.auth.admin.createUser({
        email: `${v.slug}-${kind}-${a.id.slice(0, 8)}@apps.mdv-accounts.invalid`,
        password: random62(40),
        email_confirm: true,
        user_metadata: { full_name: `${v.name} (app${kind === "test" ? ", sandbox" : ""})`, company_id: companyId, job_title: "Connected app" },
      });
      if (uErr || !u.user) {
        await admin.from("connected_apps").update({ deleted_at: new Date().toISOString(), active: false }).eq("id", a.id);
        return { ok: false, error: `Could not make the app's user: ${uErr?.message ?? "unknown error"}` };
      }
      users.push(u.user.id);
    }
    const { error: linkErr } = await admin.rpc("link_app_users", { p_app: a.id, p_user: users[0], p_test_user: users[1] });
    if (linkErr) return friendly(linkErr);
    refresh();
    return { ok: true, data: { id: a.id, secret: a.webhook_secret } };
  });
}

export async function updateApp(appId: string, values: { name: string; webhook_url: string; trusted_payments: boolean; active: boolean }): Promise<ActionResult> {
  return run(async () => {
    const session = await guard("edit");
    await ownApp(session.company!.id, appId);
    const url = webhookUrl.safeParse(values.webhook_url);
    if (!url.success) return { ok: false, error: url.error.issues[0]?.message ?? "Check the webhook address." };
    const { error } = await createAdminClient()
      .from("connected_apps")
      .update({ name: values.name.trim(), webhook_url: url.data || null, trusted_payments: values.trusted_payments, active: values.active, updated_by: session.profile.id })
      .eq("id", appId);
    if (error) return friendly(error);
    refresh();
    return { ok: true, data: null };
  });
}

/** A new API key, shown once. Only its hash is kept. */
export async function createKey(appId: string, mode: "live" | "test"): Promise<ActionResult<{ key: string }>> {
  return run(async () => {
    const session = await guard("create");
    await ownApp(session.company!.id, appId);
    const key = `mdv_${mode}_${random62(32)}`;
    const { error } = await createAdminClient().from("api_keys").insert({ company_id: session.company!.id, app_id: appId, mode, prefix: `${key.slice(0, 13)}…`, key_hash: hashKey(key), created_by: session.profile.id });
    if (error) return friendly(error);
    refresh();
    return { ok: true, data: { key } };
  });
}

export async function revokeKey(keyId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await guard("edit");
    const { error } = await createAdminClient().from("api_keys").update({ revoked_at: new Date().toISOString(), revoked_by: session.profile.id }).eq("id", keyId).eq("company_id", session.company!.id).is("revoked_at", null);
    if (error) return friendly(error);
    refresh();
    return { ok: true, data: null };
  });
}

/** The webhook secret, to set it in the app again. */
export async function revealSecret(appId: string): Promise<ActionResult<{ secret: string }>> {
  return run(async () => {
    const session = await guard("edit");
    await ownApp(session.company!.id, appId);
    const { data } = await createAdminClient().from("connected_apps").select("webhook_secret").eq("id", appId).single();
    return { ok: true, data: { secret: (data as { webhook_secret: string }).webhook_secret } };
  });
}

export async function rotateSecret(appId: string): Promise<ActionResult<{ secret: string }>> {
  return run(async () => {
    const session = await guard("edit");
    await ownApp(session.company!.id, appId);
    const secret = randomBytes(32).toString("hex");
    const { error } = await createAdminClient().from("connected_apps").update({ webhook_secret: secret, updated_by: session.profile.id }).eq("id", appId);
    if (error) return friendly(error);
    return { ok: true, data: { secret } };
  });
}

/** Sends a "ping" event now, to check the app's webhook address and secret. */
export async function sendTestEvent(appId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await guard("edit");
    const app = await ownApp(session.company!.id, appId);
    const { error } = await createAdminClient()
      .from("webhook_deliveries")
      .insert({ company_id: session.company!.id, app_id: appId, mode: "test", event: "ping", payload: { id: crypto.randomUUID(), type: "ping", created_at: new Date().toISOString(), livemode: false, data: { app: app.slug, message: "Webhook test from MDV Accounts" } } });
    if (error) return friendly(error);
    after(() => dispatchWebhooks(10).catch(() => undefined));
    refresh();
    return { ok: true, data: null };
  });
}

export async function resendDelivery(deliveryId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await guard("edit");
    const { error } = await createAdminClient().from("webhook_deliveries").update({ status: "pending", next_attempt_at: new Date().toISOString() }).eq("id", deliveryId).eq("company_id", session.company!.id).in("status", ["failed", "pending"]);
    if (error) return friendly(error);
    after(() => dispatchWebhooks(10).catch(() => undefined));
    refresh();
    return { ok: true, data: null };
  });
}
