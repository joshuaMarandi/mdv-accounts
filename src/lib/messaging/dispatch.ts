import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail, type MailAttachment } from "@/lib/email/mailer";
import { sendSms } from "@/lib/sms/kilakona";
import { documentPdf } from "@/lib/pdf/documents";
import { buildReceiptPdf, buildStatementPdf, type StatementRow } from "@/lib/data/payments";
import { loadDocData } from "@/lib/data/documents";
import { todayISO } from "@/lib/utils";
import { customerResponseMessage, quotationCreatedMessage } from "@/lib/messaging/templates";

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
    const r = await buildReceiptPdf(admin, row.payment_id, base());
    return r ? { filename: r.name, content: Buffer.from(r.pdf), contentType: "application/pdf" } : null;
  }
  if (row.template === "statement" && row.data.customer_id) {
    const { customer_id, from, to, rows } = row.data as { customer_id: string; from: string; to: string; rows: StatementRow[] };
    const r = await buildStatementPdf(admin, row.company_id, customer_id, from, to, rows ?? []);
    return { filename: r.name, content: Buffer.from(r.pdf), contentType: "application/pdf" };
  }
  return null;
}

const RESPONSES: Record<string, "accepted" | "rejected" | "received"> = { quotation_accepted: "accepted", quotation_rejected: "rejected", invoice_received: "received" };

/** Messages the database queues without a body of its own (new quotation, customer responses): written now. */
async function renderSystem(row: Row): Promise<{ subject: string; html: string; text: string } | null> {
  if ((row.template !== "quotation_created" && !RESPONSES[row.template]) || !row.document_id || row.data.html) return null;
  const admin = createAdminClient();
  const { data: d } = await admin
    .from("documents")
    .select("id, type, number, revision, total, currency, subject, created_by, customer:customers(name), company:companies(name, legal_name)")
    .eq("id", row.document_id)
    .maybeSingle();
  const doc = d as unknown as { id: string; type: string; number: string | null; revision: number; total: number; currency: string; subject: string | null; created_by: string | null; customer: { name: string } | null; company: { name: string; legal_name: string | null } | null } | null;
  if (!doc) return null;
  const url = base() ? `${base()}/sales/${doc.type === "invoice" ? "invoices" : "quotations"}/${doc.id}` : null;
  const company = doc.company?.legal_name || doc.company?.name || "MDV";
  const customerName = doc.customer?.name ?? "a customer";
  if (row.template === "quotation_created") {
    const { data: who } = doc.created_by ? await admin.from("profiles").select("full_name").eq("id", doc.created_by).maybeSingle() : { data: null };
    return quotationCreatedMessage({ company, customerName, createdBy: (who as { full_name: string } | null)?.full_name ?? null, total: Number(doc.total), currency: doc.currency, url, subject: doc.subject });
  }
  const label =
    (row.data.label as string | undefined) ??
    (doc.type === "invoice" ? `Invoice ${doc.number ?? ""}` : `Quotation ${doc.number ?? ""}${doc.revision > 1 ? ` (Rev ${doc.revision})` : ""}`).trim();
  return customerResponseMessage({
    company,
    action: RESPONSES[row.template]!,
    label,
    customerName: (row.data.customer as string | undefined) ?? customerName,
    by: (row.data.name as string | undefined) ?? null,
    reason: (row.data.reason as string | undefined) ?? null,
    owner: (row.data.owner as string | undefined) ?? null,
    url,
  });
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
        const sys = await renderSystem(row);
        const projectId = row.document_id ? ((await admin.from("documents").select("project_id").eq("id", row.document_id).maybeSingle()).data as { project_id: string } | null)?.project_id ?? null : null;
        const res = await sendMail({
          to: row.recipient,
          subject: sys?.subject ?? row.subject ?? "Accounts",
          html: sys?.html ?? String(row.data.html ?? row.body_text ?? ""),
          text: sys?.text ?? row.body_text ?? "",
          attachments: attachment ? [attachment] : undefined,
          companyId: row.company_id,
          projectId,
          noCc: row.data.no_cc === true,
        });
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
