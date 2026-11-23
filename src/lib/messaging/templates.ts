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
}) {
  const label = KINDS[slugFor(p.type)].label;
  const amount = money(p.type === "invoice" ? p.balance : p.total, p.currency);
  if (p.lang === "sw") {
    const name = SW_LABEL[p.type] ?? label;
    const lines = [
      p.reminder ? `Tunakukumbusha ${name.toLowerCase()} ${p.number} yenye kiasi cha ${amount}.` : `Tafadhali pokea ${name.toLowerCase()} ${p.number} kutoka ${p.company}.`,
      p.type === "invoice" ? `Kiasi cha kulipa: ${amount}${p.dueDate ? `, kabla ya ${dmy(p.dueDate)}` : ""}.` : p.type === "quotation" ? `Jumla: ${amount}${p.validUntil ? `, inatumika hadi ${dmy(p.validUntil)}` : ""}.` : "",
      ...(p.note ? [p.note] : []),
      "Hati ya PDF imeambatishwa. Unaweza pia kuiona mtandaoni kwa kitufe hapa chini.",
    ].filter(Boolean);
    const mail = brandedEmail({ heading: `${name} ${p.number}`, greeting: `Habari ${p.customerName},`, paragraphs: lines, button: p.url ? { label: "Angalia hati", url: p.url } : undefined, note: `Imetumwa na ${p.company} kupitia MDV Accounts.` });
    return {
      subject: `${p.reminder ? "Kumbusho: " : ""}${name} ${p.number} kutoka ${p.company}`,
      ...mail,
      sms: `${p.company}: ${name} ${p.number}, ${amount}${p.type === "invoice" && p.dueDate ? `, lipa kabla ya ${dmy(p.dueDate)}` : ""}.${p.url ? ` ${p.url}` : ""}`,
    };
  }
  const lines = [
    p.reminder ? `This is a reminder about ${label.toLowerCase()} ${p.number}, ${amount} still due.` : `Please find ${label.toLowerCase()} ${p.number} from ${p.company}.`,
    p.type === "invoice" ? `Amount due: ${amount}${p.dueDate ? `, by ${dmy(p.dueDate)}` : ""}.` : p.type === "quotation" ? `Total: ${amount}${p.validUntil ? `, valid until ${dmy(p.validUntil)}` : ""}.` : "",
    ...(p.note ? [p.note] : []),
    "The PDF is attached. You can also view it online with the button below.",
  ].filter(Boolean);
  const mail = brandedEmail({ heading: `${label} ${p.number}`, greeting: `Hello ${p.customerName},`, paragraphs: lines, button: p.url ? { label: `View the ${label.toLowerCase()}`, url: p.url } : undefined, note: `Sent by ${p.company} through MDV Accounts.` });
  return {
    subject: `${p.reminder ? "Reminder: " : ""}${label} ${p.number} from ${p.company}`,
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
