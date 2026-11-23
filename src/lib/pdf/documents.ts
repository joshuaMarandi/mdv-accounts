import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import QRCode from "qrcode";
import { KINDS, METHODS, money, slugFor, statusMeta, displayStatus } from "@/lib/sales";

/** Everything printed on a document (from the database; the same shape for the app and the public page). */
export type DocData = {
  company: { name: string; legal_name: string | null; tin: string | null; vrn: string | null; address: string | null; city: string | null; country: string | null; phone: string | null; email: string | null; website: string | null; payment_details?: string | null };
  customer: { name: string; tin: string | null; vrn: string | null; address: string | null; city: string | null; email: string | null; phone: string | null };
  project: { code: string; name: string } | null;
  source: { type: string; number: string | null } | null;
  document: {
    id: string; type: string; number: string | null; status: string; issue_date: string; due_date: string | null; valid_until: string | null; currency: string;
    reference: string | null; subject: string | null; notes: string | null; terms: string | null; subtotal: number; discount_total: number; vat_total: number; total: number;
    paid_total: number; credited_total: number; balance: number; delivered_to: string | null; delivered_at: string | null; void_reason: string | null; prices_include_vat: boolean;
  };
  lines: { description: string; quantity: number; unit: string; unit_price: number; discount_pct: number; vat_rate: number; line_net: number; line_vat: number; line_total: number }[];
  publicUrl?: string | null;
};

const GREEN: [number, number, number] = [15, 61, 52];
const GREEN2: [number, number, number] = [15, 92, 77];
const AMBER: [number, number, number] = [217, 139, 31];
const INK: [number, number, number] = [23, 33, 30];
const QUIET: [number, number, number] = [85, 98, 94];
const PAPER: [number, number, number] = [244, 243, 238];

const dmy = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d);
};
const num = (v: number, digits = 2) => new Intl.NumberFormat("en-TZ", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(v ?? 0));
const qty = (v: number) => new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 3 }).format(Number(v ?? 0));

/** Letterhead: company name and details on the left, the MDV mark on the right, a green rule. */
function letterhead(pdf: jsPDF, c: DocData["company"]) {
  const W = pdf.internal.pageSize.getWidth();
  pdf.setFillColor(...GREEN);
  pdf.roundedRect(W - 32, 12, 18, 18, 3, 3, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("MDV", W - 23, 23.2, { align: "center" });
  pdf.setFillColor(...AMBER);
  pdf.rect(W - 28, 26, 10, 1.2, "F");
  pdf.setTextColor(...GREEN);
  pdf.setFontSize(15);
  pdf.text(c.legal_name || c.name, 14, 18);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(...QUIET);
  const lines = [
    [c.address, c.city, c.country].filter(Boolean).join(", "),
    [c.phone, c.email, c.website].filter(Boolean).join("  |  "),
    [c.tin ? `TIN ${c.tin}` : "", c.vrn ? `VRN ${c.vrn}` : ""].filter(Boolean).join("   "),
  ].filter(Boolean);
  lines.forEach((l, i) => pdf.text(l, 14, 23.5 + i * 4.2));
  pdf.setDrawColor(...GREEN);
  pdf.setLineWidth(0.6);
  pdf.line(14, 37, W - 14, 37);
}

/** The document name in large green capitals, an amber rule under it, a dated seal on its right. */
function titleWithSeal(pdf: jsPDF, title: string, seal: { label: string; color: [number, number, number]; date: string } | null) {
  const W = pdf.internal.pageSize.getWidth();
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(21);
  pdf.setTextColor(...GREEN);
  pdf.text(title, W / 2, 50, { align: "center" });
  pdf.setFillColor(...AMBER);
  pdf.rect(W / 2 - 9, 53, 18, 1.1, "F");
  if (seal) {
    const cx = W - 32, cy = 47;
    pdf.setDrawColor(...seal.color);
    pdf.setLineWidth(1.1);
    pdf.circle(cx, cy, 11.5);
    pdf.setLineWidth(0.4);
    pdf.circle(cx, cy, 9.7);
    pdf.setTextColor(...seal.color);
    pdf.setFontSize(seal.label.length > 8 ? 7.5 : 9);
    pdf.text(seal.label, cx, cy + 1, { align: "center", angle: 10 });
    pdf.setFontSize(6.5);
    pdf.setFont("helvetica", "normal");
    pdf.text(seal.date, cx, cy + 5.5, { align: "center", angle: 10 });
  }
}

function sealFor(d: DocData["document"], today: string): { label: string; color: [number, number, number]; date: string } | null {
  const s = displayStatus({ type: d.type, status: d.status, valid_until: d.valid_until, due_date: d.due_date, balance: d.balance }, today);
  const red: [number, number, number] = [138, 28, 18];
  const green: [number, number, number] = [11, 74, 61];
  const grey: [number, number, number] = [63, 74, 70];
  const amber: [number, number, number] = [107, 67, 0];
  const map: Record<string, [number, number, number]> = { paid: green, accepted: green, delivered: green, applied: green, approved: green, partly_paid: amber, overdue: red, void: red, declined: red, cancelled: grey, expired: amber, sent: grey, issued: grey };
  if (s === "draft") return { label: "DRAFT", color: grey, date: dmy(today) };
  const color = map[s];
  return color ? { label: statusMeta(s).label.toUpperCase(), color, date: dmy(d.issue_date) } : null;
}

function footer(pdf: jsPDF, text: string) {
  const n = pdf.getNumberOfPages();
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(...QUIET);
    pdf.text(text, 14, H - 8);
    pdf.text(`Page ${i} of ${n}`, W - 14, H - 8, { align: "right" });
  }
}

async function qr(pdf: jsPDF, url: string | null | undefined, y: number) {
  if (!url) return;
  const W = pdf.internal.pageSize.getWidth();
  const data = await QRCode.toDataURL(url, { margin: 0, width: 240, color: { dark: "#0f3d34", light: "#ffffff" } });
  pdf.addImage(data, "PNG", W - 38, y, 24, 24);
  pdf.setFontSize(6.5);
  pdf.setTextColor(...QUIET);
  pdf.text("Scan to view online", W - 26, y + 27, { align: "center" });
}

/** A quotation, invoice, delivery note or credit note as a PDF (A4). */
export async function documentPdf(data: DocData, today: string): Promise<ArrayBuffer> {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const d = data.document;
  const kind = KINDS[slugFor(d.type)];
  const cur = d.currency;
  const isDN = d.type === "delivery_note";

  letterhead(pdf, data.company);
  titleWithSeal(pdf, kind.title, sealFor(d, today));

  // Bill to (left) and the document's details (right).
  let y = 70;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  pdf.setTextColor(...QUIET);
  pdf.text(isDN ? "DELIVER TO" : "BILL TO", 14, y);
  pdf.setTextColor(...INK);
  pdf.setFontSize(10.5);
  pdf.text(data.customer.name, 14, y + 5.5);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  const cust = [[data.customer.address, data.customer.city].filter(Boolean).join(", "), [data.customer.phone, data.customer.email].filter(Boolean).join("  |  "),
    [data.customer.tin ? `TIN ${data.customer.tin}` : "", data.customer.vrn ? `VRN ${data.customer.vrn}` : ""].filter(Boolean).join("   ")].filter(Boolean);
  cust.forEach((l, i) => pdf.text(l, 14, y + 10.5 + i * 4.2));

  const facts: [string, string][] = [
    ["Number", d.number ?? "Draft"],
    ["Date", dmy(d.issue_date)],
    ...(d.type === "invoice" && d.due_date ? [["Due date", dmy(d.due_date)] as [string, string]] : []),
    ...(d.type === "quotation" && d.valid_until ? [["Valid until", dmy(d.valid_until)] as [string, string]] : []),
    ...(d.reference ? [["Your reference", d.reference] as [string, string]] : []),
    ...(data.source?.number ? [[d.type === "credit_note" ? "For invoice" : "From", data.source.number] as [string, string]] : []),
    ...(data.project ? [["Project", data.project.name] as [string, string]] : []),
  ];
  facts.forEach(([k, v], i) => {
    pdf.setTextColor(...QUIET);
    pdf.text(k, W - 80, y + i * 5);
    pdf.setTextColor(...INK);
    pdf.setFont("helvetica", "bold");
    pdf.text(String(v), W - 14, y + i * 5, { align: "right" });
    pdf.setFont("helvetica", "normal");
  });
  y = Math.max(y + 10.5 + cust.length * 4.2, y + facts.length * 5) + 4;
  if (d.subject) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(d.subject, 14, y);
    pdf.setFont("helvetica", "normal");
    y += 5;
  }

  // Lines: zebra rows; amounts right-aligned.
  const head = isDN ? [["#", "Description", "Quantity", "Unit"]] : [["#", "Description", "Qty", "Unit", "Unit price", "Disc.", "VAT", `Amount (${cur})`]];
  const body = data.lines.map((l, i) =>
    isDN
      ? [String(i + 1), l.description, qty(l.quantity), l.unit]
      : [String(i + 1), l.description, qty(l.quantity), l.unit, num(l.unit_price), l.discount_pct ? `${num(l.discount_pct, 0)}%` : "", `${num(l.vat_rate, 0)}%`, num(d.prices_include_vat ? l.line_total : l.line_net)],
  );
  autoTable(pdf, {
    startY: y + 1,
    head,
    body,
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 2.2, textColor: INK, lineColor: [221, 220, 212], lineWidth: 0 },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8 },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: isDN ? { 0: { cellWidth: 9 }, 2: { halign: "right", cellWidth: 24 }, 3: { cellWidth: 24 } } : { 0: { cellWidth: 8 }, 2: { halign: "right", cellWidth: 14 }, 3: { cellWidth: 16 }, 4: { halign: "right", cellWidth: 26 }, 5: { halign: "right", cellWidth: 13 }, 6: { halign: "right", cellWidth: 12 }, 7: { halign: "right", cellWidth: 30 } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY ?? y + 20) + 6;

  // Totals box
  if (!isDN) {
    const rows: [string, string, boolean][] = [
      ["Subtotal", money(d.subtotal, cur), false],
      ...(Number(d.discount_total) > 0 ? [["Discount", `- ${money(d.discount_total, cur)}`, false] as [string, string, boolean]] : []),
      [`VAT`, money(d.vat_total, cur), false],
      ["Total", money(d.total, cur), true],
      ...(d.type === "invoice" && Number(d.paid_total) > 0 ? [["Paid", `- ${money(d.paid_total, cur)}`, false] as [string, string, boolean]] : []),
      ...(d.type === "invoice" && Number(d.credited_total) > 0 ? [["Credited", `- ${money(d.credited_total, cur)}`, false] as [string, string, boolean]] : []),
      ...(d.type === "invoice" && (Number(d.paid_total) > 0 || Number(d.credited_total) > 0) ? [["Balance due", money(d.balance, cur), true] as [string, string, boolean]] : []),
    ];
    const bx = W - 84;
    pdf.setFillColor(...PAPER);
    pdf.roundedRect(bx, y - 4, 70, rows.length * 6.4 + 4, 2, 2, "F");
    rows.forEach(([k, v, strong], i) => {
      pdf.setFont("helvetica", strong ? "bold" : "normal");
      pdf.setFontSize(strong ? 10 : 8.8);
      pdf.setTextColor(...(strong ? GREEN : INK));
      pdf.text(k, bx + 4, y + 1 + i * 6.4);
      pdf.text(v, W - 18, y + 1 + i * 6.4, { align: "right" });
    });
    y += rows.length * 6.4 + 6;
  } else if (d.delivered_to) {
    pdf.setFontSize(9);
    pdf.setTextColor(...INK);
    pdf.text(`Received by ${d.delivered_to}${d.delivered_at ? ` on ${dmy(d.delivered_at)}` : ""}.`, 14, y);
    y += 8;
  }

  // Payment details, notes, terms
  const H = pdf.internal.pageSize.getHeight();
  const block = (heading: string, text: string | null | undefined) => {
    if (!text) return;
    const wrapped = pdf.splitTextToSize(text, W - 70);
    if (y + 8 + wrapped.length * 4 > H - 50) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...GREEN2);
    pdf.text(heading.toUpperCase(), 14, y);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...INK);
    pdf.text(wrapped, 14, y + 4.5);
    y += 6 + wrapped.length * 4 + 2;
  };
  if (d.type === "invoice" || d.type === "quotation") block("Payment details", data.company.payment_details);
  block("Notes", d.notes);
  block("Terms", d.terms);
  if (d.status === "void") block("Void", d.void_reason ? `This document is void: ${d.void_reason}` : "This document is void.");

  // Signature and stamp, QR code
  const sy = Math.max(y + 6, H - 52);
  if (sy > H - 30) pdf.addPage();
  pdf.setDrawColor(...QUIET);
  pdf.setLineWidth(0.2);
  pdf.line(14, sy + 18, 74, sy + 18);
  pdf.line(84, sy + 18, 144, sy + 18);
  pdf.setFontSize(7.5);
  pdf.setTextColor(...QUIET);
  pdf.text(isDN ? "Received by (name and signature)" : "Authorised signature", 14, sy + 22);
  pdf.text("Company stamp", 84, sy + 22);
  await qr(pdf, data.publicUrl, sy - 4);

  footer(pdf, `${kind.label} ${d.number ?? "(draft)"} · ${data.company.legal_name || data.company.name} · Generated by MDV Accounts`);
  return pdf.output("arraybuffer");
}

/** A payment receipt. */
export async function receiptPdf(
  data: {
    company: DocData["company"];
    customer: DocData["customer"];
    payment: { receipt_number: string | null; payment_date: string; amount: number; currency: string; method: string; reference: string | null; unallocated: number; status: string };
    allocations: { number: string | null; amount: number }[];
    receivedBy: string | null;
  },
  today: string,
): Promise<ArrayBuffer> {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const p = data.payment;
  letterhead(pdf, data.company);
  titleWithSeal(pdf, "RECEIPT", p.status === "confirmed" ? { label: "PAID", color: [11, 74, 61], date: dmy(p.payment_date) } : null);
  let y = 66;
  const facts: [string, string][] = [
    ["Receipt number", p.receipt_number ?? "Pending"],
    ["Date", dmy(p.payment_date)],
    ["Received from", data.customer.name],
    ["Amount", money(p.amount, p.currency)],
    ["Method", METHODS[p.method] ?? p.method],
    ...(p.reference ? [["Reference", p.reference] as [string, string]] : []),
  ];
  pdf.setFontSize(10);
  facts.forEach(([k, v], i) => {
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(...QUIET);
    pdf.text(k, 14, y + i * 7);
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...INK);
    pdf.text(v, 70, y + i * 7);
  });
  y += facts.length * 7 + 6;
  autoTable(pdf, {
    startY: y,
    head: [["Paid towards", `Amount (${p.currency})`]],
    body: [...data.allocations.map((a) => [a.number ?? "Invoice", num(a.amount)]), ...(Number(p.unallocated) > 0 ? [["Kept as credit for the next invoice", num(p.unallocated)]] : [])],
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font: "helvetica", fontSize: 9, cellPadding: 2.4, textColor: INK },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: { 1: { halign: "right", cellWidth: 50 } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY ?? y + 20) + 14;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...INK);
  pdf.text(`Received with thanks${data.receivedBy ? ` by ${data.receivedBy}` : ""}.`, 14, y);
  pdf.line(W - 74, y + 16, W - 14, y + 16);
  pdf.setFontSize(7.5);
  pdf.setTextColor(...QUIET);
  pdf.text("Authorised signature and stamp", W - 74, y + 20);
  footer(pdf, `Receipt ${p.receipt_number ?? ""} · ${data.company.legal_name || data.company.name} · Generated by MDV Accounts · ${dmy(today)}`);
  return pdf.output("arraybuffer");
}

/** A customer's statement of account. */
export async function statementPdf(
  data: { company: DocData["company"]; customer: DocData["customer"] & { currency: string }; from: string; to: string; rows: { entry_date: string; kind: string; number: string | null; description: string; debit: number | null; credit: number | null; balance: number }[] },
  today: string,
): Promise<ArrayBuffer> {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  letterhead(pdf, data.company);
  titleWithSeal(pdf, "STATEMENT OF ACCOUNT", null);
  pdf.setFontSize(10);
  pdf.setTextColor(...INK);
  pdf.setFont("helvetica", "bold");
  pdf.text(data.customer.name, 14, 66);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...QUIET);
  pdf.text(`${dmy(data.from)} to ${dmy(data.to)}`, W - 14, 66, { align: "right" });
  const last = data.rows[data.rows.length - 1];
  autoTable(pdf, {
    startY: 72,
    head: [["Date", "Entry", "Number", "Details", "Debit", "Credit", "Balance"]],
    body: data.rows.map((r) => [dmy(r.entry_date), r.kind === "opening" ? "" : r.kind.replace("_", " "), r.number ?? "", r.description, r.debit ? num(r.debit) : "", r.credit ? num(r.credit) : "", num(r.balance)]),
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 2.2, textColor: INK },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right", fontStyle: "bold" } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const y = ((pdf as any).lastAutoTable?.finalY ?? 100) + 8;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(...GREEN);
  pdf.text(`Balance due: ${money(last?.balance ?? 0, data.customer.currency)}`, W - 14, y, { align: "right" });
  footer(pdf, `Statement · ${data.customer.name} · ${data.company.legal_name || data.company.name} · Generated by MDV Accounts · ${dmy(today)}`);
  return pdf.output("arraybuffer");
}
