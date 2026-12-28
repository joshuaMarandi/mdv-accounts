/**
 * Words printed on documents, the same on screen and in the PDF: the amount in words, the validity line
 * that opens a quotation's terms and conditions, and the status stamp under the grand total.
 */

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];

/** 0 to 999 in words ("three hundred and forty-five"). */
function hundreds(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (rest) {
    const words = rest < 20 ? ONES[rest]! : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? `-${ONES[rest % 10]}` : ""}`;
    parts.push(h ? `and ${words}` : words);
  }
  return parts.join(" ");
}

/** A whole number in words ("one million two hundred and fifty thousand"). */
export function numberInWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return "zero";
  const groups: string[] = [];
  let scale = 0;
  while (n > 0 && scale < SCALES.length) {
    const chunk = n % 1000;
    if (chunk) groups.unshift(`${hundreds(chunk)}${SCALES[scale] ? ` ${SCALES[scale]}` : ""}`);
    n = Math.floor(n / 1000);
    scale++;
  }
  return groups.join(" ");
}

const CURRENCY_WORDS: Record<string, { major: string; minor: string }> = {
  TZS: { major: "Tanzanian shillings", minor: "cents" },
  USD: { major: "US dollars", minor: "cents" },
};

/** "Seven million Tanzanian shillings only"; cents when there are any ("... and fifty cents only"). */
export function amountInWords(value: number | string, currency = "TZS"): string {
  const n = Math.round(Math.abs(Number(value) || 0) * 100);
  const major = Math.floor(n / 100);
  const minor = n % 100;
  const names = CURRENCY_WORDS[currency] ?? { major: currency, minor: "cents" };
  const text = `${numberInWords(major)} ${names.major}${minor ? ` and ${numberInWords(minor)} ${names.minor}` : ""} only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const DAY = 86_400_000;
const isoDay = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);

/** "25 Dec 2026" (date only, never shifted by a time zone). */
export function docDate(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d);
}

/** "25 Dec 2026, 14:05" (East Africa Time, 24 hour). */
export function docDateTime(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Dar_es_Salaam" }).format(d);
  return `${date}, ${time}`;
}

/**
 * The first line of a quotation's terms and conditions, worked out from its dates so it always matches
 * the valid-until date: "This quotation is valid for 7 days, until 01 Jan 2027."
 */
export function validityLine(d: { type: string; issue_date: string; valid_until: string | null }): string | null {
  if (d.type !== "quotation" || !d.valid_until || !d.issue_date) return null;
  const days = Math.round((isoDay(d.valid_until) - isoDay(d.issue_date)) / DAY);
  if (!(days > 0)) return `This quotation is valid until ${docDate(d.valid_until)}.`;
  return `This quotation is valid for ${days} day${days === 1 ? "" : "s"}, until ${docDate(d.valid_until)}.`;
}

/** The terms and conditions as printed: the validity line first, then the document's own terms. */
export function printedTerms(d: { type: string; issue_date: string; valid_until: string | null; terms: string | null }): string | null {
  const first = validityLine(d);
  const own = d.terms?.trim() || null;
  if (first && own) return `${first}\n${own}`;
  return first ?? own;
}

export type StampTone = "success" | "danger" | "warning" | "neutral" | "info";

/** Solid ink colours for the stamp (the same as the status seal in the app). */
export const STAMP_COLOR: Record<StampTone, string> = {
  success: "#0f7a3c",
  danger: "#c0141c",
  warning: "#b45309",
  neutral: "#3a3d3c",
  info: "#1f567a",
};

/**
 * The stamp under the grand total: the document's real status in its exact words, and who and when
 * for an answered quotation. Drafts have no stamp.
 */
export function documentStamp(
  d: {
    type: string; status: string; issue_date?: string | null; valid_until?: string | null; due_date?: string | null; balance?: number | string | null;
    responded_at?: string | null; responded_by?: string | null; response_reason?: string | null; sent_at?: string | null; updated_at?: string | null;
  },
  today: string,
): { word: string; tone: StampTone; lines: string[]; date: string } | null {
  if (d.status === "draft") return null;
  const stamp = stampOf(d, today);
  // The date of that status: when it was answered, paid (the last change), or sent.
  const at =
    d.status === "accepted" || d.status === "declined"
      ? d.responded_at
      : d.status === "paid" || d.status === "partly_paid" || d.status === "void" || d.status === "cancelled"
        ? d.updated_at
        : d.sent_at;
  return { ...stamp, date: docDate(at ?? d.issue_date ?? today) };
}

function stampOf(
  d: { type: string; status: string; valid_until?: string | null; due_date?: string | null; balance?: number | string | null; responded_at?: string | null; responded_by?: string | null; response_reason?: string | null },
  today: string,
): { word: string; tone: StampTone; lines: string[] } {
  const overdue = d.type === "invoice" && (d.status === "sent" || d.status === "partly_paid") && !!d.due_date && d.due_date < today && Number(d.balance ?? 0) > 0;
  const expired = d.type === "quotation" && d.status === "sent" && !!d.valid_until && d.valid_until < today;
  const when = d.responded_at ? docDateTime(d.responded_at) : "";
  const by = d.responded_by?.trim() || "";
  if (d.type === "quotation" && d.status === "accepted") {
    return { word: "Accepted", tone: "success", lines: [`Accepted${by ? ` by ${by}` : ""}${when ? ` on ${when}` : ""}`] };
  }
  if (d.type === "quotation" && d.status === "declined") {
    return {
      word: "Rejected",
      tone: "danger",
      lines: [`Rejected${by ? ` by ${by}` : ""}${when ? ` on ${when}` : ""}.${d.response_reason ? ` Reason: ${d.response_reason}` : ""}`],
    };
  }
  if (overdue) return { word: "Overdue", tone: "danger", lines: [] };
  if (expired) return { word: "Expired", tone: "warning", lines: [] };
  const words: Record<string, [string, StampTone]> = {
    sent: ["Pending", "neutral"],
    partly_paid: ["Partially paid", "warning"],
    paid: ["Paid", "success"],
    cancelled: ["Cancelled", "neutral"],
    void: ["Void", "danger"],
    issued: ["Issued", "info"],
    delivered: ["Delivered", "success"],
    approved: ["Approved", "success"],
    applied: ["Applied", "success"],
  };
  const [word, tone] = words[d.status] ?? [d.status.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), "neutral" as StampTone];
  return { word, tone, lines: [] };
}

/** The document's name in the QR caption: "Scan to view or download (Quotation)". */
export function qrCaption(label: string) {
  return `Scan to view or download (${label})`;
}

/** The company's address line on the letterhead: physical address, P.O. Box, city, country. */
export function companyAddressLine(c: { address?: string | null; po_box?: string | null; city?: string | null; country?: string | null }): string {
  const box = c.po_box?.trim().replace(/^(p\.?\s*o\.?\s*)?box\s*/i, "");
  // An address that already carries the box (older settings) is not given it twice.
  const withBox = box && !/\bbox\b|s\.?\s*l\.?\s*p\.?/i.test(c.address ?? "") ? `P.O. Box ${box}` : null;
  return [c.address, withBox, c.city, c.country].map((s) => s?.trim()).filter(Boolean).join(", ");
}
