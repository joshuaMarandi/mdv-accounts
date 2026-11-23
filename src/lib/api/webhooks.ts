import "server-only";
import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Webhooks to the connected apps. Each delivery is a POST of the event JSON with
 *   MDV-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the app's webhook secret>
 *   MDV-Event: invoice.paid    MDV-Delivery: <delivery id>
 * Any 2xx answer is success. Otherwise it is tried again after 1, 5, 15, 30 minutes, then hourly,
 * for 24 hours, then marked failed (it can be sent again from Settings > Connected apps).
 */
const RETRY_MINUTES = [1, 5, 15, 30, 60];
const GIVE_UP_MS = 24 * 60 * 60 * 1000;

export function signWebhook(secret: string, body: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

type Delivery = { id: string; app_id: string; event: string; payload: unknown; attempts: number; created_at: string; connected_apps: { webhook_url: string | null; webhook_secret: string; active: boolean } };

export async function dispatchWebhooks(limit = 50): Promise<{ sent: number; failed: number }> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("webhook_deliveries")
    .select("id, app_id, event, payload, attempts, created_at, connected_apps!inner(webhook_url, webhook_secret, active)")
    .eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString())
    .order("created_at")
    .limit(limit);
  let sent = 0;
  let failed = 0;
  for (const d of (data ?? []) as unknown as Delivery[]) {
    const { data: taken } = await admin.from("webhook_deliveries").update({ status: "sending" }).eq("id", d.id).eq("status", "pending").select("id");
    if (!taken?.length) continue;
    const url = d.connected_apps.webhook_url;
    let ok = false;
    let code: number | null = null;
    let error: string | null = null;
    if (!url || !d.connected_apps.active) {
      error = "The app has no webhook address, or it is turned off.";
    } else {
      const body = JSON.stringify(d.payload);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": "MDV-Accounts-Webhooks/1", "MDV-Event": d.event, "MDV-Delivery": d.id, "MDV-Signature": signWebhook(d.connected_apps.webhook_secret, body) },
          body,
          signal: AbortSignal.timeout(10_000),
          redirect: "manual",
        });
        code = res.status;
        ok = res.status >= 200 && res.status < 300;
        if (!ok) error = `HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`;
      } catch (e) {
        error = (e as Error).message;
      }
    }
    const attempts = d.attempts + 1;
    const giveUp = !ok && Date.now() - new Date(d.created_at).getTime() > GIVE_UP_MS;
    const wait = RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)];
    await admin
      .from("webhook_deliveries")
      .update(
        ok
          ? { status: "sent", attempts, response_status: code, last_error: null, delivered_at: new Date().toISOString() }
          : { status: giveUp ? "failed" : "pending", attempts, response_status: code, last_error: error, next_attempt_at: new Date(Date.now() + wait * 60_000).toISOString() },
      )
      .eq("id", d.id);
    if (ok) sent++;
    else failed++;
  }
  // A run that stopped half way leaves "sending" rows: give them back after 5 minutes.
  await admin.from("webhook_deliveries").update({ status: "pending" }).eq("status", "sending").lt("next_attempt_at", new Date(Date.now() - 5 * 60_000).toISOString());
  return { sent, failed };
}
