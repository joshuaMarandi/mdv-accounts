import "server-only";
import { brandedEmail, type EmailButton } from "@/lib/email/layout";
import { KINDS, money, slugFor } from "@/lib/sales";

type Lang = "en" | "sw";
const dmy = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : "";

const SW_LABEL: Record<string, string> = { quotation: "Nukuu ya bei (proforma)", invoice: "Ankara", delivery_note: "Hati ya kupokea mzigo", credit_note: "Hati ya punguzo" };

/** "William" from "William Laizer" (titles such as Mr or Dr skipped); null when there is no name. */
export function firstName(name: string | null | undefined): string | null {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const first = words.find((w) => !/^(mr|mrs|ms|miss|dr|eng|prof|bi|bw)\.?$/i.test(w));
  return first ? first.replace(/[,.;:]+$/, "") : null;
}

/** The services a document is for: its item descriptions (the first line of each), without repeats. */
export function servicesOf(lines: { description: string | null }[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of lines ?? []) {
    const d = (l.description ?? "").split("\n")[0]!.trim();
    if (d && !seen.has(d.toLowerCase())) {
      seen.add(d.toLowerCase());
      out.push(d);
    }
  }
  return out;
}

/** The purposes of a document from its "For" field: several are separated by new lines or semicolons. */
export function purposesOf(subject: string | null | undefined): string[] {
  return (subject ?? "")
    .split(/[\n;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * Email (and SMS) for a document sent to the customer, in English or Swahili, with the PDF attached.
 * "Dear William," (the contact's first name, the personal customer's, else "Dear Customer,"), one line
 * asking for a review (the reference in bold), then Quotation or Invoice amount, For (the item
 * descriptions) and Valid until (or Due date), then the buttons: Accept and Reject
 * on a quotation, Received on an invoice (each recipient's own link, no sign-in).
 */
export function documentMessage(p: {
  lang: Lang;
  type: string;
  number: string;
  customerName: string;
  /** Who this copy is for (a contact person). */
  recipientName?: string | null;
  /** The first name for the greeting; "Customer" when null. */
  firstName?: string | null;
  company: string;
  total: number;
  balance: number;
  currency: string;
  dueDate: string | null;
  validUntil: string | null;
  url: string | null;
  /** What the document is for (one or several). */
  purposes?: string[];
  note?: string;
  reminder?: boolean;
  /** A quotation's Accept and Reject page (no sign-in needed), for this recipient. */
  respondUrl?: string | null;
  /** An invoice's Received page (no sign-in needed), for this recipient. */
  receivedUrl?: string | null;
  revision?: number;
}) {
  const label = KINDS[slugFor(p.type)].label;
  const rev = p.revision && p.revision > 1 ? ` (Rev ${p.revision})` : "";
  const amount = money(p.type === "invoice" && p.reminder ? p.balance : p.total, p.currency);
  const purposes = p.purposes ?? [];
  const forValue: string | string[] | null = purposes.length === 0 ? null : purposes.length === 1 ? purposes[0]! : purposes;
  const sw = p.lang === "sw";
  const name = sw ? (SW_LABEL[p.type] ?? label) : label;
  const doc = `${name.toLowerCase()} ${p.number}${rev}`;
  // The reference is set in bold in the opening sentence.
  const ref = `**${doc}**`;
  const greeting = sw ? `Mpendwa ${p.firstName || "Mteja"},` : `Dear ${p.firstName || "Customer"},`;
  const ask =
    p.type === "quotation"
      ? sw
        ? `Tafadhali pitia ${ref} kutoka ${p.company} na utumie kitufe hapa chini kutupa maoni yako.`
        : `Please review ${ref} from ${p.company} and use the button below to share your feedback.`
      : p.type === "invoice"
        ? sw
          ? `Tafadhali pitia ${ref} kutoka ${p.company} na utumie kitufe hapa chini kuthibitisha kuwa umeipokea.`
          : `Please review ${ref} from ${p.company} and use the button below to acknowledge receipt.`
        : sw
          ? `Tafadhali pokea ${ref} kutoka ${p.company}.`
          : `Please find ${ref} from ${p.company}.`;
  const details: [string, string | string[]][] =
    p.type === "quotation" || p.type === "invoice"
      ? [
          [
            p.type === "invoice" && p.reminder
              ? sw ? "Kiasi kinachodaiwa" : "Balance due"
              : p.type === "invoice"
                ? sw ? "Kiasi cha ankara" : "Invoice amount"
                : sw ? "Kiasi cha nukuu" : "Quotation amount",
            amount,
          ],
          ...(forValue ? [[sw ? "Kwa ajili ya" : "For", forValue] as [string, string | string[]]] : []),
          ...(p.type === "quotation" && p.validUntil ? [[sw ? "Inatumika hadi" : "Valid until", dmy(p.validUntil)] as [string, string]] : []),
          ...(p.type === "invoice" && p.dueDate ? [[sw ? "Lipa kabla ya" : "Due date", dmy(p.dueDate)] as [string, string]] : []),
        ]
      : [];
  const lines = [...(p.reminder ? [sw ? `Huu ni ukumbusho kuhusu ${doc}.` : `This is a reminder about ${doc}.`] : []), ask, ...(p.note ? [p.note] : [])];
  const buttons: EmailButton[] = p.respondUrl
    ? [
        { label: sw ? "Kubali" : "Accept", url: `${p.respondUrl}?answer=accept`, tone: "primary" },
        { label: sw ? "Kataa" : "Reject", url: `${p.respondUrl}?answer=reject`, tone: "danger" },
      ]
    : p.receivedUrl
      ? [{ label: sw ? "Nimepokea" : "Received", url: p.receivedUrl, tone: "primary" }]
      : p.url
        ? [{ label: sw ? "Angalia hati" : `View the ${label.toLowerCase()}`, url: `${p.url}?via=email`, tone: "primary" }]
        : [];
  const mail = brandedEmail({
    brand: p.company,
    // No title above the greeting; nothing under the buttons but the footer.
    greeting,
    paragraphs: lines,
    details,
    buttons,
  });
  const dueSms = p.type === "invoice" && p.dueDate ? (sw ? `, lipa kabla ya ${dmy(p.dueDate)}` : `, due ${dmy(p.dueDate)}`) : "";
  return {
    subject: sw ? `${p.reminder ? "Kumbusho: " : ""}${name} ${p.number}${rev} kutoka ${p.company}` : `${p.reminder ? "Reminder: " : ""}${label} ${p.number}${rev} from ${p.company}`,
    ...mail,
    sms: `${p.company}: ${name} ${p.number}, ${amount}${dueSms}.${p.url ? ` ${p.url}` : ""}`,
  };
}

/** Email for a receipt (payment confirmed): the paid invoices, each a link to its page, and what is still owed. */
export function receiptMessage(p: {
  lang: Lang; receipt: string; customerName: string; company: string; amount: number; currency: string; date: string;
  reference?: string | null; lines?: { number: string | null; amount: number; outstanding: number; url: string | null }[]; credit?: number;
}) {
  const amount = money(p.amount, p.currency);
  const n2 = (v: number) => new Intl.NumberFormat("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v ?? 0));
  const sw = p.lang === "sw";
  const lines = p.lines ?? [];
  const rows = [
    ...lines.map((l) => [{ text: l.number ?? (sw ? "Ankara" : "Invoice"), url: l.url }, n2(l.amount), n2(l.outstanding)]),
    ...(Number(p.credit) > 0 ? [[sw ? "Salio kwa ankara ijayo" : "Kept as credit for the next invoice", n2(Number(p.credit)), "-"]] : []),
  ];
  const table = rows.length
    ? {
        head: sw
          ? ["Ankara iliyolipwa", `Kiasi kilichopokelewa (${p.currency})`, `Salio linalodaiwa (${p.currency})`]
          : [lines.length > 1 ? "Paid invoices" : "Paid invoice", `Amount received (${p.currency})`, `Outstanding balance (${p.currency})`],
        rows,
        right: [1, 2],
      }
    : undefined;
  const ref = p.reference?.trim() || "-";
  if (sw) {
    const mail = brandedEmail({
      heading: `Risiti ${p.receipt}`,
      greeting: `Habari ${p.customerName},`,
      paragraphs: [`Tumepokea malipo yako ya ${amount} tarehe ${dmy(p.date)}. Asante.`, "Risiti ya PDF imeambatishwa."],
      details: [["Namba ya risiti", p.receipt], ["Namba ya kumbukumbu", ref]],
      table,
    });
    return { subject: `Risiti ${p.receipt} kutoka ${p.company}`, ...mail, sms: `${p.company}: tumepokea ${amount}, risiti ${p.receipt}. Asante.` };
  }
  const mail = brandedEmail({
    heading: `Receipt ${p.receipt}`,
    greeting: `Hello ${p.customerName},`,
    paragraphs: [`We received your payment of ${amount} on ${dmy(p.date)}. Thank you.`, "The receipt is attached as a PDF."],
    details: [["Receipt number", p.receipt], ["Reference number", ref]],
    table,
  });
  return { subject: `Receipt ${p.receipt} from ${p.company}`, ...mail, sms: `${p.company}: we received ${amount}, receipt ${p.receipt}. Thank you.` };
}

/** Email for a statement of account. */
export function statementMessage(p: { lang: Lang; customerName: string; company: string; balance: number; currency: string; from: string; to: string }) {
  const amount = money(p.balance, p.currency);
  if (p.lang === "sw") {
    const mail = brandedEmail({ heading: "Taarifa ya akaunti", greeting: `Habari ${p.customerName},`, paragraphs: [`Taarifa ya akaunti yako kuanzia ${dmy(p.from)} hadi ${dmy(p.to)} imeambatishwa.`, `Salio linalodaiwa: ${amount}.`] });
    return { subject: `Taarifa ya akaunti kutoka ${p.company}`, ...mail };
  }
  const mail = brandedEmail({ heading: "Statement of account", greeting: `Hello ${p.customerName},`, paragraphs: [`Your statement from ${dmy(p.from)} to ${dmy(p.to)} is attached.`, `Balance due: ${amount}.`] });
  return { subject: `Statement of account from ${p.company}`, ...mail };
}

/** To the office mailbox when any quotation is made (sent or not), with a link to it in the app. */
export function quotationCreatedMessage(p: { company: string; customerName: string; createdBy: string | null; total: number; currency: string; url: string | null; subject: string | null }) {
  const mail = brandedEmail({
    brand: p.company,
    heading: "New quotation created",
    greeting: "Hello,",
    paragraphs: [
      `${p.createdBy ?? "A colleague"} created a quotation for ${p.customerName}${p.total ? `, ${money(p.total, p.currency)}` : ""}.`,
      ...(p.subject ? [`Subject: ${p.subject}.`] : []),
      "It is a draft until it is sent.",
    ],
    buttons: p.url ? [{ label: "Open the quotation", url: p.url, tone: "primary" }] : [],
  });
  return { subject: `New quotation for ${p.customerName}`, ...mail };
}

/**
 * To the responsible people (the document's creator and those chosen in the settings) when a customer
 * accepts or rejects a quotation, or confirms an invoice was received. Names the customer and the
 * document; a rejection carries the reason.
 */
export function customerResponseMessage(p: {
  company: string;
  action: "accepted" | "rejected" | "received";
  label: string;
  customerName: string;
  by: string | null;
  reason?: string | null;
  owner: string | null;
  url: string | null;
}) {
  const who = p.by && p.by !== p.customerName ? `${p.by} (${p.customerName})` : p.customerName;
  const doc = p.label.charAt(0).toLowerCase() + p.label.slice(1);
  const heading = p.action === "received" ? `${p.label}: receipt confirmed` : `${p.label} was ${p.action}`;
  const first = p.action === "received" ? `${who} confirmed receipt of ${doc}.` : `${who} ${p.action} ${doc}.`;
  const rest =
    p.action === "rejected"
      ? [`Reason: ${p.reason ?? ""}`, "You can revise it and send it again as the next revision, with the same number."]
      : p.action === "accepted"
        ? ["A draft invoice was made from it. Check it and send it."]
        : [];
  const mail = brandedEmail({
    brand: p.company,
    heading,
    greeting: `Dear ${firstName(p.owner) ?? "colleague"},`,
    paragraphs: [first, ...rest],
    buttons: p.url ? [{ label: p.action === "received" ? "Open the invoice" : "Open the quotation", url: p.url, tone: "primary" }] : [],
  });
  return { subject: heading, ...mail };
}
