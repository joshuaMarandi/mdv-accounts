import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail, type MailAttachment } from "@/lib/email/mailer";
import { sendSms } from "@/lib/sms/kilakona";
import { documentPdf } from "@/lib/pdf/documents";
import { buildReceiptPdf, buildStatementPdf, type StatementRow } from "@/lib/data/payments";
import { loadDocData } from "@/lib/data/documents";
import { todayISO } from "@/lib/utils";

type Row = { id: string; company_id: string; channel: "email" | "sms"; recipient: string; template: string; subject: string | null; body_text: string | null; document_id: string | null; payment_id: string | null; data: Record<string, unknown>; attempts: number };

const MAX_ATTEMPTS = 5;
const base = () => process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? null;

/** The PDF that goes with a message: the document, the receipt, or the statement. */
async function attachmentFor(row: Row): Promise<MailAttachment | null> {
  const admin = createAdminClient();
  const today = todayISO();
  if (row.document_id) {
    const data = await loadDocData(admin, row.document_id, base());
    if (!data) return null;
    const pdf = await documentPdf(data, today);
    return { filename: `${data.document.number ?? "document"}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" };
  }
  if (row.payment_id) {
    const r = await buildReceiptPdf(admin, row.payment_id);
    return r ? { filename: r.name, content: Buffer.from(r.pdf), contentType: "application/pdf" } : null;
  }
  if (row.template === "statement" && row.data.customer_id) {
    const { customer_id, from, to, rows } = row.data as { customer_id: string; from: string; to: string; rows: StatementRow[] };
    const r = await buildStatementPdf(admin, row.company_id, customer_id, from, to, rows ?? []);
    return { filename: r.name, content: Buffer.from(r.pdf), contentType: "application/pdf" };
  }
  return null;
}

/** Sends what is waiting in the outbox (and retries failures, up to 5 times). Returns counts. */
export async function dispatchOutbox(limit = 25): Promise<{ sent: number; failed: number }> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("message_outbox")
    .select("id, company_id, channel, recipient, template, subject, body_text, document_id, payment_id, data, attempts")
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(limit);
  let sent = 0;
  let failed = 0;
  // Sandbox companies (API test keys) never email or text anyone.
  const { data: sandboxes } = await admin.from("companies").select("id").not("settings->sandbox_of", "is", null);
  const sandbox = new Set((sandboxes ?? []).map((r: { id: string }) => r.id));
  for (const row of (data ?? []) as Row[]) {
    if (sandbox.has(row.company_id)) {
      await admin.from("message_outbox").update({ status: "skipped", last_error: "Sandbox: not sent" }).eq("id", row.id);
      continue;
    }
    // Take it (another run may be sending too).
    const { data: taken } = await admin.from("message_outbox").update({ status: "sending" }).eq("id", row.id).in("status", ["pending", "failed"]).select("id");
    if (!taken?.length) continue;
    let ok = false;
    let error: string | null = null;
    let ref: string | null = null;
    try {
      if (row.channel === "email") {
        const attachment = row.data.attach === false ? null : await attachmentFor(row);
        const res = await sendMail({ to: row.recipient, subject: row.subject ?? "MDV Accounts", html: String(row.data.html ?? row.body_text ?? ""), text: row.body_text ?? "", attachments: attachment ? [attachment] : undefined });
        ok = res.ok;
        error = res.ok ? null : res.error;
      } else {
        const res = await sendSms(row.recipient, row.body_text ?? "");
        ok = res.ok;
        error = res.ok ? null : res.error;
        ref = res.ok ? res.ref : null;
      }
    } catch (e) {
      error = (e as Error).message;
    }
    await admin
      .from("message_outbox")
      .update(ok ? { status: "sent", sent_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: null, provider_ref: ref } : { status: "failed", attempts: row.attempts + 1, last_error: error })
      .eq("id", row.id);
    if (ok) sent++;
    else failed++;
  }
  return { sent, failed };
}
