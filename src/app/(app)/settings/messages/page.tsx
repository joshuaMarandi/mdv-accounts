import { PageHeader } from "@/components/shell/page-title";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email/mailer";
import { smsConfigured } from "@/lib/sms/kilakona";
import { MessagesTable } from "./messages-table";
import { TestEmailButton } from "./test-email";

/** Every email and SMS the app sent or tried to send, with failures to resend. */
export default async function MessagesPage() {
  const session = await requirePermission("settings.messages", "view");
  const supabase = await createClient();
  const { data } = await supabase.from("message_outbox").select("id, channel, recipient, template, subject, status, attempts, last_error, created_at, sent_at, document_id, payment_id").order("created_at", { ascending: false }).limit(1000);
  const rows = (data ?? []) as { status: string }[];
  return (
    <>
      <PageHeader title="Emails and SMS" description="Documents, receipts, statements and reminders sent to customers. Failed messages are retried 5 times, then wait for Resend."
        actions={session.can("settings.messages", "edit") ? <TestEmailButton defaultTo={session.email ?? ""} configured={emailConfigured()} /> : null}
      />
      <Tiles
        tiles={[
          { label: "Email", value: emailConfigured() ? "Ready" : "Not set up", sub: emailConfigured() ? "SMTP set in .env.local" : "Set SMTP_USER and SMTP_PASSWORD", tone: emailConfigured() ? "success" : "danger" },
          { label: "SMS", value: smsConfigured() ? "Ready" : "Not set up", sub: smsConfigured() ? "Kilakona" : "Set the KILAKONA_ values", tone: smsConfigured() ? "success" : "warning" },
          { label: "Sent", value: String(rows.filter((r) => r.status === "sent").length) },
          { label: "Failed", value: String(rows.filter((r) => r.status === "failed").length), tone: rows.some((r) => r.status === "failed") ? "danger" : undefined },
        ]}
      />
      <MessagesTable rows={(data ?? []) as Record<string, unknown>[]} canRetry={session.can("settings.messages", "edit")} />
    </>
  );
}
