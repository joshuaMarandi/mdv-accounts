import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import { queueBillingMessages, type BillingAction } from "@/lib/billing/notify";
import { dispatchWebhooks } from "@/lib/api/webhooks";

/**
 * Background jobs, called by the server's cron every 10 minutes:
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://accounts.example.com/api/cron
 * Subscription billing (invoices, reminders, trials, suspensions), then the messages it queued and
 * any others waiting, monthly expenses, and the webhooks to the connected apps.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const admin = createAdminClient();
  const billing = await admin.rpc("run_billing", {});
  const actions = (billing.data ?? []) as BillingAction[];
  const queued = billing.error ? 0 : await queueBillingMessages(actions);
  const messages = await dispatchOutbox(100);
  const { data: recurring, error } = await admin.rpc("run_recurring_expenses");
  const webhooks = await dispatchWebhooks(100);
  return Response.json({
    billing: billing.error ? billing.error.message : { actions: actions.length, invoices: actions.filter((a) => a.action === "invoice").length, messages_queued: queued },
    messages,
    recurring_expenses: error ? error.message : recurring,
    webhooks,
  });
}
