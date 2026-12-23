import type { ChipTone } from "@/components/patterns/status-chip";

export type DocType = "quotation" | "invoice" | "delivery_note" | "credit_note";

/** Each document type: its address, names, permission and statuses. */
export const KINDS = {
  quotations: { type: "quotation", label: "Quotation", plural: "Quotations", title: "PROFORMA INVOICE", resource: "sales.quotations", prefix: "QT" },
  invoices: { type: "invoice", label: "Invoice", plural: "Invoices", title: "TAX INVOICE", resource: "sales.invoices", prefix: "INV" },
  "delivery-notes": { type: "delivery_note", label: "Delivery note", plural: "Delivery notes", title: "DELIVERY NOTE", resource: "sales.delivery_notes", prefix: "DN" },
  "credit-notes": { type: "credit_note", label: "Credit note", plural: "Credit notes", title: "CREDIT NOTE", resource: "sales.credit_notes", prefix: "CN" },
} as const satisfies Record<string, { type: DocType; label: string; plural: string; title: string; resource: string; prefix: string }>;

export type KindSlug = keyof typeof KINDS;
export const isKind = (s: string): s is KindSlug => s in KINDS;
export const slugFor = (type: string): KindSlug => (Object.entries(KINDS).find(([, k]) => k.type === type)?.[0] ?? "invoices") as KindSlug;
export const docHref = (d: { id: string; type: string }) => `/sales/${slugFor(d.type)}/${d.id}`;

const STATUS: Record<string, { label: string; tone: ChipTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  accepted: { label: "Accepted", tone: "success" },
  declined: { label: "Declined", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
  partly_paid: { label: "Partly paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  void: { label: "Void", tone: "neutral" },
  issued: { label: "Issued", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
  approved: { label: "Approved", tone: "info" },
  applied: { label: "Applied", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  pending_approval: { label: "Waiting for approval", tone: "warning" },
  submitted: { label: "Waiting for finance manager", tone: "warning" },
  approved_fm: { label: "Waiting for director", tone: "warning" },
  awaiting_ceo: { label: "Waiting for CEO", tone: "warning" },
  trial: { label: "Trial", tone: "info" },
  active: { label: "Active", tone: "success" },
  past_due: { label: "Past due", tone: "warning" },
  suspended: { label: "Suspended", tone: "danger" },
  sending: { label: "Sending", tone: "info" },
  failed: { label: "Failed", tone: "danger" },
  revoked: { label: "Revoked", tone: "neutral" },
};
/** Invoices use their own words: sent is Pending, then Partially paid and Fully paid. */
const INVOICE_STATUS: Record<string, { label: string; tone: ChipTone }> = {
  sent: { label: "Pending", tone: "neutral" },
  partly_paid: { label: "Partially paid", tone: "warning" },
  paid: { label: "Fully paid", tone: "success" },
};
export const statusMeta = (s: string, type?: string) =>
  (type === "invoice" ? INVOICE_STATUS[s] : undefined) ?? STATUS[s] ?? { label: s.replace(/_/g, " "), tone: "neutral" as ChipTone };

/** The status shown: a sent quotation past its date is Expired; an unpaid invoice past due is Overdue. */
export function displayStatus(d: { type: string; status: string; valid_until?: string | null; due_date?: string | null; balance?: number | string | null }, today: string): string {
  if (d.type === "quotation" && d.status === "sent" && d.valid_until && d.valid_until < today) return "expired";
  if (d.type === "invoice" && (d.status === "sent" || d.status === "partly_paid") && d.due_date && d.due_date < today && Number(d.balance ?? 0) > 0) return "overdue";
  return d.status;
}

const nf0 = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "TZS 1,250,000" (cents shown only when there are any) or "USD 1,250.00". */
export function money(value: number | string | null | undefined, currency = "TZS") {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return "";
  const whole = Math.abs(n % 1) < 0.005;
  return `${currency} ${currency === "TZS" && whole ? nf0.format(n) : nf2.format(n)}`;
}

export const METHODS: Record<string, string> = {
  bank: "Bank transfer",
  mpesa: "M-Pesa",
  tigopesa: "Mixx by Yas (Tigo Pesa)",
  airtel: "Airtel Money",
  halopesa: "HaloPesa",
  cash: "Cash",
  cheque: "Cheque",
  card: "Card",
  other: "Other",
};

export const UNITS = ["item", "Drivers", "Pcs", "month", "year", "seat", "vehicle", "inspection", "day", "hour", "trip", "litre", "km", "service"];
/** The Unit list's last choice: the user types the unit's name. */
export const OTHER_UNIT = "__other__";
