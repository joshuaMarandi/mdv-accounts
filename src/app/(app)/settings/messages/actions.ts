"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { rpc } from "@/lib/rpc";
import { dispatchOutbox } from "@/lib/messaging/dispatch";
import { z } from "zod";
import type { ActionResult } from "@/lib/actions";
import { requirePermission } from "@/lib/auth/session";
import { appUrl } from "@/lib/app-url";
import { brandedEmail } from "@/lib/email/layout";
import { sendMail, smtpSummary, verifySmtp } from "@/lib/email/mailer";
import { companyDisplayName } from "@/lib/owner-name";
import { formatDate } from "@/lib/utils";

/** Puts a failed message back in the queue and sends it now. */
export async function retryMessage(id: string): Promise<ActionResult> {
  const res = await rpc("retry_message", { p_id: id });
  if (!res.ok) return res;
  after(async () => {
    await dispatchOutbox(10).catch((e) => console.error("[messages]", (e as Error).message));
  });
  revalidatePath("/settings/messages");
  return { ok: true, data: null };
}

export type TestEmailResult = {
  connected: boolean;
  sent: boolean;
  error: string | null;
  to: string;
  cc: string | null;
  from: string;
  server: string;
  response: string | null;
  accepted: string[];
  rejected: string[];
  messageId: string | null;
  at: string;
};

/** Logs in to the email server, then sends a long test email to the given address and reports what the server said. */
export async function sendTestEmail(to: string): Promise<ActionResult<TestEmailResult>> {
  const session = await requirePermission("settings.messages", "edit");
  const address = z.string().trim().toLowerCase().email().safeParse(to);
  if (!address.success) return { ok: false, error: "Enter a valid email address." };
  const smtp = smtpSummary();
  if (!smtp) return { ok: false, error: "Email is not configured. Set SMTP_USER and SMTP_PASSWORD in .env.local." };

  const companyId = session.company?.id ?? null;
  const company = await companyDisplayName(companyId);
  const fromName = smtp.fromName || `Account | ${company}`;
  const at = new Date();
  const when = formatDate(at, true);
  const base: Omit<TestEmailResult, "connected" | "sent" | "error" | "response" | "accepted" | "rejected" | "messageId"> = {
    to: address.data,
    cc: smtp.cc && smtp.cc !== address.data ? smtp.cc : null,
    from: `${fromName} <${smtp.from}>`,
    server: `${smtp.host}:${smtp.port} (${smtp.secure ? "SSL" : "STARTTLS"}), login ${smtp.user}`,
    at: at.toISOString(),
  };

  const check = await verifySmtp();
  if (!check.ok) return { ok: true, data: { ...base, connected: false, sent: false, error: check.error, response: null, accepted: [], rejected: [], messageId: null } };

  const url = await appUrl();
  const first = session.profile.full_name?.trim().split(/\s+/)[0] || "there";
  const mail = brandedEmail({
    heading: "Test email",
    greeting: `Dear ${first},`,
    paragraphs: [
      `This is a test email from **Accounts**, sent on ${when} to check that emails from ${company} leave the app and reach the people they are meant for. Please check each point in the list below: each one is something a customer will see, so it is worth checking once on a computer and once on a phone.`,
      "If you are reading this, the email server accepted the message and it was delivered to this mailbox. Quotations, invoices, receipts, statements and reminders use the same server, the same sender and the same layout as this email.",
      "When everything looks right, there is nothing more to do. If something is wrong (the email went to spam, the logo is missing, or the copy did not arrive), note what you saw and the time of this email, and give it to the person who manages Accounts.",
      "Emails that land in spam are usually fixed in cPanel under Email Deliverability: SPF and DKIM for the sending domain should both show as valid.",
    ],
    details: [
      ["Sent on", when],
      ["Sent by", session.profile.full_name || session.email || "A user"],
      ["From", base.from],
      ["To", base.to],
      ...(base.cc ? ([["Copy to", base.cc]] as [string, string][]) : []),
      ...(smtp.replyTo ? ([["Replies go to", smtp.replyTo]] as [string, string][]) : []),
      ["Email server", `${smtp.host}, port ${smtp.port}`],
    ],
    table: {
      head: ["Check", "What you should see"],
      rows: [
        ["Inbox", "This email is in the inbox, not in spam, junk or promotions."],
        ["Sender", `The sender shows as ${base.from}.`],
        ["Logo and name", `The ${company} logo and name are at the top.`],
        ["Copy", base.cc ? `${base.cc} received a copy of this email.` : "No office copy is set (MAIL_CC is off)."],
        ["Button", "The Open Accounts button below opens the app."],
        ["Footer", "The company email, phone and website show at the bottom."],
        ["Phone", "The email reads well on a phone, with nothing cut off."],
      ],
    },
    buttons: [{ label: "Open Accounts", url: `${url}/settings/messages`, tone: "primary" }],
    note: "This is a test. No document was sent and nothing was changed in Accounts. You can delete this email.",
  });

  const res = await sendMail({ to: address.data, subject: `Test email from Accounts, ${when}`, html: mail.html, text: mail.text, companyId });
  if (!res.ok) return { ok: true, data: { ...base, connected: true, sent: false, error: res.error, response: null, accepted: [], rejected: [], messageId: null } };
  return {
    ok: true,
    data: { ...base, connected: true, sent: true, error: null, response: res.info?.response ?? null, accepted: res.info?.accepted ?? [], rejected: res.info?.rejected ?? [], messageId: res.info?.messageId ?? null },
  };
}
