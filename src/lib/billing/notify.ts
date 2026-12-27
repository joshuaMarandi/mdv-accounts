import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadDocData } from "@/lib/data/documents";
import { documentMessage, servicesOf } from "@/lib/messaging/templates";
import { brandedEmail } from "@/lib/email/layout";
import { normalizePhone } from "@/lib/sms/kilakona";
import { formatDate } from "@/lib/utils";

export type BillingAction =
  | { action: "invoice"; invoice_id: string; subscription_id: string; company_id: string }
  | { action: "reminder"; invoice_id: string; company_id: string; days: number }
  | { action: "trial_ending"; subscription_id: string; company_id: string; trial_ends_on: string }
  | { action: "suspended"; subscription_id: string; company_id: string };

const base = () => process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? null;

type Sub = { id: string; customer_id: string; billing_emails: string[]; billing_phones: string[]; packages: { name: string } | null; customers: { name: string; email: string | null; phone: string | null; language: string } | null };

async function loadSub(id: string): Promise<Sub | null> {
  const { data } = await createAdminClient()
    .from("subscriptions")
    .select("id, customer_id, billing_emails, billing_phones, packages(name), customers(name, email, phone, language)")
    .eq("id", id)
    .maybeSingle();
  return data as unknown as Sub | null;
}

function recipients(sub: Sub | null, customer: { email: string | null; phone: string | null } | null) {
  const emails = sub?.billing_emails?.length ? sub.billing_emails : customer?.email ? [customer.email] : [];
  const phones = sub?.billing_phones?.length ? sub.billing_phones : customer?.phone ? [customer.phone] : [];
  return {
    emails: [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))],
    phones: [...new Set(phones.map((p) => normalizePhone(p)).filter((p): p is string => !!p))],
  };
}

/** Sandbox companies (test keys) never email or text anyone. */
async function sandboxIds(): Promise<Set<string>> {
  const { data } = await createAdminClient().from("companies").select("id").not("settings->sandbox_of", "is", null);
  return new Set((data ?? []).map((r: { id: string }) => r.id));
}

/**
 * Turns what the billing job did into messages in the outbox: the new invoice (PDF attached),
 * reminders, the trial ending, suspension. Returns how many messages were queued.
 */
export async function queueBillingMessages(actions: BillingAction[]): Promise<number> {
  if (!actions.length) return 0;
  const admin = createAdminClient();
  const sandbox = await sandboxIds();
  let queued = 0;
  const rows: Record<string, unknown>[] = [];
  for (const a of actions) {
    if (sandbox.has(a.company_id)) continue;
    if (a.action === "invoice" || a.action === "reminder") {
      const data = await loadDocData(admin, a.invoice_id, base());
      if (!data) continue;
      const raw = data.raw as { customer_id: string; subscription_id: string | null };
      const sub = raw.subscription_id ? await loadSub(raw.subscription_id) : null;
      const { data: cust } = await admin.from("customers").select("email, phone, language").eq("id", raw.customer_id).maybeSingle();
      const c = cust as { email: string | null; phone: string | null; language: string } | null;
      const msg = documentMessage({
        lang: (c?.language as "en" | "sw") ?? "en",
        type: "invoice",
        number: data.document.number ?? "",
        customerName: data.customer.name,
        company: data.company.legal_name || data.company.name,
        purposes: servicesOf(data.lines),
        total: Number(data.document.total),
        balance: Number(data.document.balance),
        currency: data.document.currency,
        dueDate: data.document.due_date,
        validUntil: null,
        url: data.publicUrl ?? null,
        reminder: a.action === "reminder",
        note: a.action === "invoice" && sub?.packages ? `For your ${sub.packages.name} subscription.` : undefined,
      });
      const to = recipients(sub, c);
      for (const email of to.emails) rows.push({ company_id: a.company_id, channel: "email", recipient: email, template: a.action === "invoice" ? "billing_invoice" : "billing_reminder", subject: msg.subject, body_text: msg.text, document_id: a.invoice_id, data: { html: msg.html } });
      for (const phone of to.phones) rows.push({ company_id: a.company_id, channel: "sms", recipient: phone, template: a.action === "invoice" ? "billing_invoice_sms" : "billing_reminder_sms", body_text: msg.sms, document_id: a.invoice_id, data: {} });
      continue;
    }
    const sub = await loadSub(a.subscription_id);
    if (!sub?.customers) continue;
    const sw = sub.customers.language === "sw";
    const pkg = sub.packages?.name ?? "subscription";
    const { data: co } = await admin.from("companies").select("name, legal_name").eq("id", a.company_id).maybeSingle();
    const company = (co as { name: string; legal_name: string | null } | null)?.legal_name || (co as { name: string } | null)?.name || "MDV";
    const text =
      a.action === "trial_ending"
        ? sw
          ? `Kipindi chako cha majaribio cha ${pkg} kinaisha ${formatDate(a.trial_ends_on)}. Ankara ya kwanza itatumwa kabla ya hapo.`
          : `Your ${pkg} trial ends on ${formatDate(a.trial_ends_on)}. The first invoice will be sent before then.`
        : sw
          ? `Huduma yako ya ${pkg} imesimamishwa kwa sababu ankara hazijalipwa. Lipa ankara zilizobaki ili irudi mara moja.`
          : `Your ${pkg} subscription is suspended because invoices are unpaid. Pay what is due and it comes back at once.`;
    const subject = a.action === "trial_ending" ? (sw ? `Majaribio ya ${pkg} yanaisha` : `Your ${pkg} trial is ending`) : sw ? `Huduma ya ${pkg} imesimamishwa` : `Your ${pkg} subscription is suspended`;
    const mail = brandedEmail({ heading: subject, greeting: sw ? `Habari ${sub.customers.name},` : `Hello ${sub.customers.name},`, paragraphs: [text], note: `${company}, through Accounts.` });
    const to = recipients(sub, sub.customers);
    for (const email of to.emails) rows.push({ company_id: a.company_id, channel: "email", recipient: email, template: `billing_${a.action}`, subject, body_text: mail.text, data: { html: mail.html, attach: false } });
    for (const phone of to.phones) rows.push({ company_id: a.company_id, channel: "sms", recipient: phone, template: `billing_${a.action}_sms`, body_text: `${company}: ${text}`, data: {} });
  }
  if (rows.length) {
    const { error } = await admin.from("message_outbox").insert(rows);
    if (!error) queued = rows.length;
  }
  return queued;
}
