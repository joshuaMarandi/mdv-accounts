import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";
import { brandLogoBytes } from "@/lib/logo";
import { COMPANY_SLOT, DETAILS_SLOT, FOOTER_SLOT, FOOTER_TEXT_SLOT, LOGO_SLOT } from "@/lib/email/layout";
import { companyContact, companyContactLines, companyDisplayName } from "@/lib/owner-name";

/**
 * SMTP sender. Defaults suit Gmail with an app password:
 *   SMTP_USER=you@gmail.com  SMTP_PASSWORD=<16-character app password>
 * Any other SMTP server works by setting SMTP_HOST, SMTP_PORT and SMTP_SECURE.
 */
let transporter: Transporter | null = null;

function config() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD?.replace(/\s+/g, ""); // Google shows app passwords in groups of four
  if (!user || !pass) return null;
  const port = Number(process.env.SMTP_PORT ?? 465);
  return {
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port,
    secure: (process.env.SMTP_SECURE ?? (port === 465 ? "true" : "false")) === "true",
    auth: { user, pass },
    // Sent from account@mdvfleet.co.tz as "Account | <company name from the settings>". The address must be one
    // the SMTP account may send as (the mailbox itself, or an alias of it); MAIL_FROM changes it.
    // A name put in MAIL_FROM by mistake is not used as the address (the name belongs in MAIL_FROM_NAME).
    from: process.env.MAIL_FROM?.includes("@") ? process.env.MAIL_FROM.trim() : user,
    replyTo: process.env.MAIL_REPLY_TO || undefined,
  };
}

export function emailConfigured() {
  return config() !== null;
}

export type MailAttachment = { filename: string; content: Buffer; contentType?: string; cid?: string };
export type MailMessage = {
  to: string | string[];
  cc?: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  /** Whose logo goes in the header (the main company when not given). */
  companyId?: string | null;
  /** A document's project: its own logo is used when it has one. */
  projectId?: string | null;
  /** No copy to the office mailbox: sign-in links, or mail already addressed to it. */
  noCc?: boolean;
};

/** Every email is copied to the office mailbox (MAIL_CC, default info@mdvfleet.co.tz; "off" turns it off). */
export function officeCc(): string | null {
  const v = (process.env.MAIL_CC ?? "info@mdvfleet.co.tz").trim();
  return !v || v.toLowerCase() === "off" ? null : v.toLowerCase();
}

/** The main company (not an API sandbox), for mail sent outside any company (password reset). */
async function mainCompanyId(): Promise<string | null> {
  try {
    const { data } = await createAdminClient().from("companies").select("id").is("settings->sandbox_of", null).order("created_at").limit(1).maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  } catch {
    return null;
  }
}

/** Puts the company logo in the header slot (as an inline image), or empties the slot when there is none. */
async function withLogo(message: MailMessage): Promise<{ html: string; attachments: MailAttachment[] }> {
  const attachments = [...(message.attachments ?? [])];
  if (!message.html.includes(LOGO_SLOT)) return { html: message.html, attachments };
  const bytes = await brandLogoBytes(message.companyId ?? (await mainCompanyId()), message.projectId);
  if (!bytes) return { html: message.html.replaceAll(LOGO_SLOT, ""), attachments };
  attachments.push({ filename: "logo.png", content: Buffer.from(bytes), contentType: "image/png", cid: "company-logo" });
  const img = `<img src="cid:company-logo" alt="" style="display:block;max-height:56px;max-width:150px;border:0;margin:0 14px 0 0">`;
  return { html: message.html.replaceAll(LOGO_SLOT, img), attachments };
}
/** What the mail server said when it took the message ("250 OK ..."), and which addresses it accepted. */
export type MailReceipt = { messageId: string; response: string; accepted: string[]; rejected: string[] };
export type MailResult = { ok: true; info?: MailReceipt } | { ok: false; error: string };

/** The email settings in use, without the password (for the test screen). */
export function smtpSummary() {
  const c = config();
  if (!c) return null;
  return { host: c.host, port: c.port, secure: c.secure, user: c.auth.user, from: c.from, fromName: process.env.MAIL_FROM_NAME || null, replyTo: c.replyTo ?? null, cc: officeCc() };
}

/** A plain-words reason for an SMTP failure. */
function smtpError(e: unknown): string {
  const err = e as { message?: string; responseCode?: number; code?: string };
  if (err.responseCode === 535 || err.code === "EAUTH") return "The email server rejected the login. Check SMTP_USER and SMTP_PASSWORD (for Gmail, use an app password).";
  if (err.code === "ETIMEDOUT" || err.code === "ECONNECTION" || err.code === "ESOCKET") {
    const port = Number(process.env.SMTP_PORT ?? 465);
    const tip = port === 587 ? "Ports 465 and 587 may both be blocked by a firewall between this server and the mail server." : "The port may be blocked; try SMTP_PORT=587 with SMTP_SECURE=false.";
    return `Could not reach the email server (${err.message ?? err.code}). ${tip}`;
  }
  if (err.code === "EDNS" || err.code === "ENOTFOUND") return `The email server name was not found (${err.message ?? err.code}). Check SMTP_HOST.`;
  return err.message ?? "The email could not be sent.";
}

/** Connects and logs in to the email server without sending anything. */
export async function verifySmtp(): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = config();
  if (!c) return { ok: false, error: "Email is not configured. Set SMTP_USER and SMTP_PASSWORD in .env.local." };
  const t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.auth, connectionTimeout: 15000, greetingTimeout: 15000 });
  try {
    await t.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: smtpError(e) };
  } finally {
    t.close();
  }
}

export async function sendMail(message: MailMessage): Promise<MailResult> {
  const c = config();
  if (!c) {
    return { ok: false, error: "Email is not configured. Set SMTP_USER and SMTP_PASSWORD in .env.local." };
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.auth, pool: true, maxConnections: 3 });
  }
  try {
    const to = (Array.isArray(message.to) ? message.to : [message.to]).map((x) => x.toLowerCase());
    const office = message.noCc ? null : officeCc();
    const cc = [...new Set([...(message.cc ?? []), ...(office ? [office] : [])].map((x) => x.toLowerCase()))].filter((x) => !to.includes(x));
    const company = await companyDisplayName(message.companyId ?? null);
    const logo = await withLogo(message);
    const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const contact = (await companyContactLines(message.companyId ?? null))
      .map((l) => `<p style="margin:2px 0 0;font-size:12px;line-height:17px;color:#55625e">${esc(l)}</p>`)
      .join("");
    // The footer: info email | phone | website, from the settings; the email and the website are links.
    const info = await companyContact(message.companyId ?? null);
    const site = info?.website?.trim() || null;
    const siteUrl = site ? (/^https?:\/\//i.test(site) ? site : `https://${site}`) : null;
    const link = "color:#0f5c4d;text-decoration:underline";
    const footer = [
      info?.email ? `<a href="mailto:${esc(info.email)}" style="${link}">${esc(info.email)}</a>` : "",
      info?.phone ? esc(info.phone) : "",
      site && siteUrl ? `<a href="${esc(siteUrl)}" style="${link}">${esc(site.replace(/^https?:\/\//i, ""))}</a>` : "",
    ].filter(Boolean).join(" | ");
    const footerText = [info?.email, info?.phone, site?.replace(/^https?:\/\//i, "")].filter(Boolean).join(" | ");
    const html = logo.html.replaceAll(COMPANY_SLOT, esc(company)).replaceAll(DETAILS_SLOT, contact).replaceAll(FOOTER_SLOT, footer);
    const text = message.text.replaceAll(COMPANY_SLOT, company).replaceAll(FOOTER_TEXT_SLOT, footerText);
    const attachments = logo.attachments;
    const from = { name: process.env.MAIL_FROM_NAME || `Account | ${company}`, address: c.from };
    const sent = await transporter.sendMail({ from, replyTo: c.replyTo, to: message.to, cc: cc.length ? cc : undefined, subject: message.subject, html, text, attachments: attachments.length ? attachments : undefined });
    const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : String((x as { address?: string }).address ?? x))) : []);
    return { ok: true, info: { messageId: String(sent.messageId ?? ""), response: String(sent.response ?? ""), accepted: list(sent.accepted), rejected: list(sent.rejected) } };
  } catch (e) {
    return { ok: false, error: smtpError(e) };
  }
}
