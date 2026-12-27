import { KINDS, METHODS, money, slugFor } from "@/lib/sales";

/** One line of a document's history, written in plain words. */
export type HistoryLine = {
  text: string;
  /** A link that follows the text (for example the invoice a quotation became). */
  link?: { href: string; label: string };
  /** A short explanation shown on hover (for example what "Converted" means). */
  tip?: string;
  /** Extra detail on its own line (a reason). */
  detail?: string;
};

type Event = { event: string; detail: Record<string, unknown> | null; actor_id: string | null };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Who did it: the staff member, else the customer's contact by name (with the company), else the
 * customer, else "Someone".
 */
function actor(e: Event, staff: (id: string) => string | null, customer: string) {
  if (e.actor_id) return staff(e.actor_id) ?? "A staff member";
  const d = e.detail ?? {};
  const name = str(d.name);
  const company = str(d.customer) ?? customer;
  if (name && company && name !== company) return `${name} (${company})`;
  return name ?? company ?? "Someone";
}

/**
 * The history entry for an event, in simple words: "Juma Mollel (Moshi Haulage Ltd) opened the quotation
 * from the email", "Accepted by Juma Mollel (Moshi Haulage Ltd)", "Converted to invoice INV-2026-0004".
 */
export function describeEvent(
  e: Event,
  ctx: { type: string; currency: string; customer: string; staff: (id: string) => string | null; docs: Map<string, { type: string; number: string | null }> },
): HistoryLine {
  const d = e.detail ?? {};
  const label = KINDS[slugFor(ctx.type)].label.toLowerCase();
  const who = actor(e, ctx.staff, ctx.customer);
  const rev = d.revision ? ` (Rev ${String(d.revision)})` : "";
  const amount = d.amount ? money(Number(d.amount), ctx.currency) : null;
  switch (e.event) {
    case "created": {
      const from = str(d.from);
      return { text: from ? `${who} made this ${label} from ${String(d.from_type ?? "document").replace(/_/g, " ")} ${from}` : `${who} created the ${label}` };
    }
    case "sent":
      return { text: `${who} sent the ${label}${d.number ? ` ${String(d.number)}` : ""}${rev}` };
    case "resent":
      return { text: `${who} sent the ${label} again` };
    case "emailed":
      return { text: `Emailed to ${String(d.to ?? "the customer")}` };
    case "sms":
      return { text: `SMS sent to ${String(d.to ?? "the customer")}` };
    case "viewed": {
      const via = str(d.via);
      if (via === "qr") return { text: `${e.detail?.name ? who : "Someone"} opened the ${label} from the QR code` };
      if (via === "pdf") return { text: `${e.detail?.name ? who : "Someone"} downloaded the PDF` };
      if (via === "email") return { text: `${who} opened the ${label} from the email` };
      return { text: `${who} opened the ${label} from its link` };
    }
    case "accepted":
      return d.by === "staff"
        ? { text: `Accepted by ${str(d.name) ?? ctx.customer}, recorded by ${who}` }
        : { text: `Accepted by ${who}${rev}` };
    case "declined":
      return {
        text: d.by === "staff" ? `Rejected by ${str(d.name) ?? ctx.customer}, recorded by ${who}` : `Rejected by ${who}${rev}`,
        detail: str(d.reason) ? `Reason: ${str(d.reason)}` : undefined,
      };
    case "received":
      return { text: `${who} confirmed receipt of the ${label}` };
    case "revised":
      return { text: `${who} changed it to Rev ${String(d.revision ?? "")} to send again`, detail: str(d.reason) ? `Rejected because: ${str(d.reason)}` : undefined };
    case "converted": {
      const to = str(d.to_type) ?? "invoice";
      const target = d.to_id ? ctx.docs.get(String(d.to_id)) : undefined;
      const toLabel = KINDS[slugFor(to)].label;
      return {
        text: `Converted to ${toLabel.toLowerCase()}`,
        link: d.to_id ? { href: `/sales/${slugFor(to)}/${String(d.to_id)}`, label: target?.number ?? `the ${toLabel.toLowerCase()} (draft)` } : undefined,
        tip:
          to === "invoice"
            ? "The accepted quotation was turned into an invoice, with the same lines, discount and VAT. The invoice starts as a draft."
            : `A ${toLabel.toLowerCase()} was made from this ${label}, with the same lines.`,
      };
    }
    case "cancelled":
      return { text: `${who} cancelled the ${label}` };
    case "issued":
      return { text: `${who} issued the ${label}` };
    case "delivered":
      return { text: `Delivered${d.received_by ? `, received by ${String(d.received_by)}` : ""}` };
    case "approved":
      return { text: `${who} approved the ${label}` };
    case "voided":
      return { text: `${who} voided the ${label}`, detail: str(d.reason) ? `Reason: ${str(d.reason)}` : undefined };
    case "payment":
      return { text: `Payment${amount ? ` of ${amount}` : ""} recorded${d.method ? ` (${METHODS[String(d.method)] ?? String(d.method)})` : ""}` };
    case "paid":
      return { text: "Fully paid" };
    case "partly_paid":
      return { text: `Partially paid${amount ? `: ${amount}` : ""}` };
    case "credited":
      return { text: `Credit note applied${amount ? `: ${amount}` : ""}` };
    case "credit_used":
      return { text: `The customer's credit was used${amount ? `: ${amount}` : ""}` };
    case "allocation_removed":
      return { text: `A payment was taken off${amount ? `: ${amount}` : ""}` };
    case "link_revoked":
      return { text: `${who} turned the customer link off` };
    default:
      return { text: `${e.event.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}${amount ? `: ${amount}` : ""}` };
  }
}
