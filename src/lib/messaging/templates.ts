import "server-only";
import { brandedEmail } from "@/lib/email/layout";
import { KINDS, money, slugFor } from "@/lib/sales";

type Lang = "en" | "sw";
const dmy = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : "";

const SW_LABEL: Record<string, string> = { quotation: "Nukuu ya bei (proforma)", invoice: "Ankara", delivery_note: "Hati ya kupokea mzigo", credit_note: "Hati ya punguzo" };

/** Email (and SMS) for a document sent to the customer, in English or Swahili. */
export function documentMessage(p: {
  lang: Lang;
  type: string;
  number: string;
  customerName: string;
  company: string;
  total: number;
  balance: number;
  currency: string;
  dueDate: string | null;
  validUntil: string | null;
  url: string | null;
  note?: string;
  reminder?: boolean;
  /** A quotation's Accept and Reject pages (no sign-in needed). */
  respondUrl?: string | null;
  revision?: number;
}) {
  const label = KINDS[slugFor(p.type)].label;
  const rev = p.revision && p.revision > 1 ? ` (Rev ${p.revision})` : "";
  const amount = money(p.type === "invoice" ? p.balance : p.total, p.currency);
  if (p.lang === "sw") {
    const name = SW_LABEL[p.type] ?? label;
    const lines = [
      p.reminder ? `Tunakukumbusha ${name.toLowerCase()} ${p.number} yenye kiasi cha ${amount}.` : `Tafadhali pokea ${name.toLowerCase()} ${p.number} kutoka ${p.company}.`,
      p.type === "invoice" ? `Kiasi cha kulipa: ${amount}${p.dueDate ? `, kabla ya ${dmy(p.dueDate)}` : ""}.` : p.type === "quotation" ? `Jumla: ${amount}${p.validUntil ? `, inatumika hadi ${dmy(p.validUntil)}` : ""}.` : "",
      ...(p.note ? [p.note] : []),
      p.respondUrl ? "Hati ya PDF imeambatishwa. Tafadhali ikubali au uikatae kwa vitufe hapa chini; ukikataa, tuambie sababu." : "Hati ya PDF imeambatishwa. Unaweza pia kuiona mtandaoni kwa kitufe hapa chini.",
    ].filter(Boolean);
    const mail = brandedEmail({
      brand: p.company,
      heading: `${name} ${p.number}${rev}`,
      greeting: `Habari ${p.customerName},`,
      paragraphs: lines,
      buttons: p.respondUrl
        ? [{ label: "Kubali", url: `${p.respondUrl}?answer=accept`, tone: "primary" }, { label: "Kataa", url: `${p.respondUrl}?answer=reject`, tone: "danger" }, ...(p.url ? [{ label: "Angalia hati", url: p.url, tone: "outline" as const }] : [])]
        : p.url ? [{ label: "Angalia hati", url: p.url, tone: "primary" }] : [],
      note: `Imetumwa na ${p.company} kupitia MDV Accounts.`,
    });
    return {
      subject: `${p.reminder ? "Kumbusho: " : ""}${name} ${p.number}${rev} kutoka ${p.company}`,
      ...mail,
      sms: `${p.company}: ${name} ${p.number}, ${amount}${p.type === "invoice" && p.dueDate ? `, lipa kabla ya ${dmy(p.dueDate)}` : ""}.${p.url ? ` ${p.url}` : ""}`,
    };
  }
  const lines = [
    p.reminder ? `This is a reminder about ${label.toLowerCase()} ${p.number}, ${amount} still due.` : `Please find ${label.toLowerCase()} ${p.number} from ${p.company}.`,
    p.type === "invoice" ? `Amount due: ${amount}${p.dueDate ? `, by ${dmy(p.dueDate)}` : ""}.` : p.type === "quotation" ? `Total: ${amount}${p.validUntil ? `, valid until ${dmy(p.validUntil)}` : ""}.` : "",
    ...(p.note ? [p.note] : []),
    p.respondUrl ? "The PDF is attached. Please accept or reject it with the buttons below; if you reject it, tell us why." : "The PDF is attached. You can also view it online with the button below.",
  ].filter(Boolean);
  const mail = brandedEmail({
    brand: p.company,
    heading: `${label} ${p.number}${rev}`,
    greeting: `Hello ${p.customerName},`,
    paragraphs: lines,
    buttons: p.respondUrl
      ? [{ label: "Accept", url: `${p.respondUrl}?answer=accept`, tone: "primary" }, { label: "Reject", url: `${p.respondUrl}?answer=reject`, tone: "danger" }, ...(p.url ? [{ label: "View online", url: p.url, tone: "outline" as const }] : [])]
      : p.url ? [{ label: `View the ${label.toLowerCase()}`, url: p.url, tone: "primary" }] : [],
    note: `Sent by ${p.company} through MDV Accounts.`,
  });
  return {
    subject: `${p.reminder ? "Reminder: " : ""}${label} ${p.number}${rev} from ${p.company}`,
    ...mail,
    sms: `${p.company}: ${label} ${p.number}, ${amount}${p.type === "invoice" && p.dueDate ? `, due ${dmy(p.dueDate)}` : ""}.${p.url ? ` ${p.url}` : ""}`,
  };
}

/** Email for a receipt (payment confirmed). */
export function receiptMessage(p: { lang: Lang; receipt: string; customerName: string; company: string; amount: number; currency: string; date: string }) {
  const amount = money(p.amount, p.currency);
  if (p.lang === "sw") {
    const mail = brandedEmail({ heading: `Risiti ${p.receipt}`, greeting: `Habari ${p.customerName},`, paragraphs: [`Tumepokea malipo yako ya ${amount} tarehe ${dmy(p.date)}. Asante.`, "Risiti ya PDF imeambatishwa."] });
    return { subject: `Risiti ${p.receipt} kutoka ${p.company}`, ...mail, sms: `${p.company}: tumepokea ${amount}, risiti ${p.receipt}. Asante.` };
  }
  const mail = brandedEmail({ heading: `Receipt ${p.receipt}`, greeting: `Hello ${p.customerName},`, paragraphs: [`We received your payment of ${amount} on ${dmy(p.date)}. Thank you.`, "The receipt is attached as a PDF."] });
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
    note: "Sent by MDV Accounts.",
  });
  return { subject: `New quotation for ${p.customerName}`, ...mail };
}

/** To the quotation's owner when the customer rejects it, with the reason. */
export function quotationRejectedMessage(p: { company: string; label: string; customerName: string; by: string | null; reason: string; owner: string | null; url: string | null }) {
  const mail = brandedEmail({
    brand: p.company,
    heading: `${p.label} was rejected`,
    greeting: `Hello ${p.owner ?? ""}`.trim() + ",",
    paragraphs: [`${p.by ? `${p.by} (${p.customerName})` : p.customerName} rejected ${p.label.toLowerCase()}.`, `Reason: ${p.reason}`, "You can revise it and send it again as the next revision, with the same number."],
    buttons: p.url ? [{ label: "Open the quotation", url: p.url, tone: "primary" }] : [],
    note: "Sent by MDV Accounts.",
  });
  return { subject: `${p.label} was rejected`, ...mail };
}
