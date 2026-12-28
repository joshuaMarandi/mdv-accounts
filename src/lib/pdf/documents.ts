import "server-only";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import QRCode from "qrcode";
import { KINDS, METHODS, money, slugFor } from "@/lib/sales";
import { cardNumber, documentTotals, totalLines } from "@/lib/totals";
import { amountInWords, companyAddressLine, documentStamp, printedTerms, qrCaption, STAMP_COLOR } from "@/lib/document-text";
import { companyLogoDataUrl } from "@/lib/logo";
import { embedDmSans } from "@/lib/pdf/fonts";
import { SEAL, SEAL_BLUE, SEAL_RED, sealDate, sealText, STAMP, STAMP_STAR } from "@/lib/seal";

/** Everything printed on a document (from the database; the same shape for the app and the public page). */
export type DocData = {
  company: {
    id?: string; name: string; legal_name: string | null; tin: string | null; vrn: string | null; address: string | null; po_box?: string | null; city: string | null; country: string | null;
    phone: string | null; email: string | null; website: string | null; payment_details?: string | null; logo_url?: string | null;
    /** Set when the document's project has its own logo: that logo is printed instead of the company's. */
    logo_project_id?: string | null;
  };
  customer: { name: string; tin: string | null; vrn: string | null; address: string | null; city: string | null; email: string | null; phone: string | null };
  project: { code: string; name: string } | null;
  source: { type: string; number: string | null } | null;
  document: {
    id: string; type: string; number: string | null; status: string; issue_date: string; due_date: string | null; valid_until: string | null; currency: string;
    reference: string | null; subject: string | null; notes: string | null; terms: string | null; subtotal: number; discount_total: number; vat_total: number; total: number;
    paid_total: number; credited_total: number; balance: number; delivered_to: string | null; delivered_at: string | null; void_reason: string | null; prices_include_vat: boolean;
    discount_pct?: number | null; vat_rate?: number | null; revision?: number | null; response_reason?: string | null; responded_at?: string | null; responded_by?: string | null;
  };
  lines: { description: string; quantity: number; unit: string; unit_price: number; discount_pct: number; vat_rate: number; line_net: number; line_vat: number; line_total: number }[];
  /** The director's signature from the company settings (a PNG data URL) and name. No title is printed. */
  signer?: { name: string | null; job_title: string | null; signature: string | null; signed_at: string | null; seal?: string | null } | null;
  publicUrl?: string | null;
};

const GREEN: [number, number, number] = [15, 61, 52];
const GREEN2: [number, number, number] = [15, 92, 77];
const INK: [number, number, number] = [23, 33, 30];
const QUIET: [number, number, number] = [85, 98, 94];
const FAINT: [number, number, number] = [150, 158, 155];
const LINE: [number, number, number] = [221, 220, 212];
const PAPER: [number, number, number] = [244, 243, 238];

const dmy = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d);
};
const num = (v: number, digits = 2) => new Intl.NumberFormat("en-TZ", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(v ?? 0));
const qty = (v: number) => new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 3 }).format(Number(v ?? 0));
const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** A new A4 page set in DM Sans. */
function newPdf(): { pdf: jsPDF; font: string } {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  return { pdf, font: embedDmSans(pdf) };
}

/** An image's size scaled to fit within a box, keeping its shape. */
function fit(pdf: jsPDF, dataUrl: string, maxW: number, maxH: number) {
  const { width, height } = pdf.getImageProperties(dataUrl);
  const scale = Math.min(maxW / width, maxH / height);
  return { w: width * scale, h: height * scale };
}

function imageFormat(dataUrl: string) {
  return /^data:image\/jpe?g/i.test(dataUrl) ? "JPEG" : "PNG";
}

/** The company seal (muhuri), kept in its shape inside a square, next to the signature. */
function drawSeal(pdf: jsPDF, seal: string | null | undefined, x: number, y: number, size: number) {
  if (!seal) return;
  try {
    const { w, h } = fit(pdf, seal, size, size);
    pdf.addImage(seal, imageFormat(seal), x + (size - w) / 2, y + (size - h) / 2, w, h);
  } catch {
    // A seal that cannot be read is left off.
  }
}

/** Text set along the seal's ring, one letter at a time: over the top (reading outwards) or along the bottom. */
function arcText(pdf: jsPDF, text: string, cx: number, cy: number, r: number, spanDeg: number, fontMm: number, top: boolean) {
  const chars = [...text];
  let size = fontMm / 0.3528;
  pdf.setFontSize(size);
  let widths = chars.map((ch) => pdf.getTextWidth(ch));
  const max = (r * spanDeg * Math.PI) / 180;
  const natural = widths.reduce((a, b) => a + b, 0);
  if (natural > max) {
    size *= max / natural;
    pdf.setFontSize(size);
    widths = chars.map((ch) => pdf.getTextWidth(ch));
  }
  const span = widths.reduce((a, b) => a + b, 0) / r;
  let done = 0;
  chars.forEach((ch, i) => {
    const w = widths[i]!;
    const mid = (done + w / 2) / r;
    done += w;
    const phi = top ? -Math.PI / 2 - span / 2 + mid : Math.PI / 2 + span / 2 - mid;
    const tx = top ? -Math.sin(phi) : Math.sin(phi);
    const ty = top ? Math.cos(phi) : -Math.cos(phi);
    const px = cx + r * Math.cos(phi) - (w / 2) * tx;
    const py = cy + r * Math.sin(phi) - (w / 2) * ty;
    pdf.text(ch, px, py, { angle: (Math.atan2(-ty, tx) * 180) / Math.PI });
  });
}

/**
 * The company seal next to the signature. With no image in the settings the system draws it like the
 * rubber stamp, with the document's own date in red in the middle; an uploaded image is printed as it is.
 */
function drawDatedSeal(pdf: jsPDF, font: string, company: DocData["company"], image: string | null | undefined, iso: string | null, x: number, y: number, size: number) {
  if (image) return drawSeal(pdf, image, x, y, size);
  const t = sealText(company);
  const R = size / 2;
  const cx = x + R;
  const cy = y + R;
  const blue = hex(SEAL_BLUE);
  pdf.setDrawColor(...blue);
  pdf.setLineWidth(R * 0.027);
  pdf.circle(cx, cy, R, "S");
  pdf.setLineWidth(R * 0.015);
  pdf.circle(cx, cy, R * SEAL.ring2, "S");
  pdf.setLineWidth(R * 0.019);
  pdf.circle(cx, cy, R * SEAL.inner, "S");
  pdf.setFont(font, "bold");
  pdf.setTextColor(...blue);
  const fontMm = (SEAL.cap / 0.7) * R;
  arcText(pdf, t.top, cx, cy, R * SEAL.topBaseline, SEAL.topSpan, fontMm, true);
  arcText(pdf, t.bottom, cx, cy, R * SEAL.bottomBaseline, SEAL.bottomSpan, fontMm, false);
  // A star on each side, between the two texts.
  pdf.setFillColor(...blue);
  const gap = (180 - SEAL.bottomSpan) / 4;
  for (const deg of [gap, 180 - gap]) {
    const a = (deg * Math.PI) / 180;
    const rr = ((SEAL.topBaseline + SEAL.bottomBaseline) / 2) * R;
    const sx = cx + rr * Math.cos(a);
    const sy = cy + rr * Math.sin(a);
    star(pdf, sx, sy, 5 * (R / 96));
  }
  pdf.setTextColor(...hex(SEAL_RED));
  pdf.setFontSize((SEAL.dateSize * R) / 0.3528);
  pdf.text(sealDate(iso), cx, cy + (t.middle ? 0.021 : 0.073) * R, { align: "center" });
  if (t.middle) {
    pdf.setFont(font, "normal");
    pdf.setTextColor(...blue);
    pdf.setFontSize((SEAL.boxSize * R) / 0.3528);
    pdf.text(t.middle, cx, cy + 0.333 * R, { align: "center" });
  }
}

/** A small five-point star, filled. */
function star(pdf: jsPDF, x: number, y: number, outer: number) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const k = i % 2 === 0 ? outer : outer * 0.42;
    const b = -Math.PI / 2 + (i * Math.PI) / 5;
    return [x + k * Math.cos(b), y + k * Math.sin(b)] as const;
  });
  pdf.lines(pts.slice(1).map((p, i) => [p[0] - pts[i]![0], p[1] - pts[i]![1]]), pts[0][0], pts[0][1], [1, 1], "F", true);
}

/**
 * The round status stamp under the grand total (drawn, never an image): a double ring, the document type
 * round the top, the exact status on a solid band, the date of that status round the bottom, two stars.
 */
function drawStatusStamp(pdf: jsPDF, font: string, p: { type: string; word: string; date: string; color: string }, x: number, y: number, size: number) {
  const R = size / 2;
  const cx = x + R;
  const cy = y + R;
  const color = hex(p.color);
  pdf.setDrawColor(...color);
  pdf.setLineWidth(R * 0.031);
  pdf.circle(cx, cy, R, "S");
  pdf.setLineWidth(R * 0.015);
  pdf.circle(cx, cy, R * STAMP.ring2, "S");
  pdf.setLineWidth(R * 0.017);
  pdf.circle(cx, cy, R * STAMP.inner, "S");
  pdf.setFont(font, "bold");
  pdf.setTextColor(...color);
  const fontMm = (STAMP.cap / 0.7) * R;
  arcText(pdf, p.type.toUpperCase(), cx, cy, R * STAMP.topBaseline, STAMP.topSpan, fontMm, true);
  arcText(pdf, p.date, cx, cy, R * STAMP.bottomBaseline, STAMP.bottomSpan, fontMm, false);
  pdf.setFillColor(...color);
  const rr = ((STAMP.topBaseline + STAMP.bottomBaseline) / 2) * R;
  for (const deg of [STAMP_STAR, 180 - STAMP_STAR]) {
    const a = (deg * Math.PI) / 180;
    star(pdf, cx + rr * Math.cos(a), cy + rr * Math.sin(a), R * 0.057);
  }
  const bw = STAMP.bandWidth * R;
  const bh = STAMP.bandHalf * 2 * R;
  pdf.rect(cx - bw / 2, cy - bh / 2, bw, bh, "F");
  const word = p.word.toUpperCase();
  let pt = (STAMP.word * R) / 0.3528;
  pdf.setFontSize(pt);
  const room = bw - R * 0.16;
  const w = pdf.getTextWidth(word);
  if (w > room) {
    pt *= room / w;
    pdf.setFontSize(pt);
  }
  pdf.setTextColor(255, 255, 255);
  pdf.text(word, cx, cy + pt * 0.3528 * 0.36, { align: "center" });
}

/**
 * Letterhead: a dark green bar, the logo (up to 56 px high), the company name and contact lines, a green rule.
 * Returns where the content starts.
 */
async function letterhead(pdf: jsPDF, font: string, c: DocData["company"], box: { w: number; h: number } = { w: 42, h: 15 }): Promise<number> {
  const W = pdf.internal.pageSize.getWidth();
  pdf.setFillColor(...GREEN);
  pdf.rect(0, 0, W, 1.4, "F");
  let x = 14;
  // A taller logo box (the receipt) moves the text down to stay centred on it, and the rule below it.
  const shift = Math.max(0, (box.h - 15) / 2);
  const logo = await companyLogoDataUrl(c.id, Boolean(c.logo_url), c.logo_project_id);
  if (logo) {
    try {
      const { w, h } = fit(pdf, logo, box.w, box.h);
      pdf.addImage(logo, imageFormat(logo), 14, 9 + (box.h - h) / 2, w, h);
      x = 14 + w + 5;
    } catch {
      x = 14;
    }
  }
  pdf.setTextColor(...INK);
  pdf.setFont(font, "bold");
  pdf.setFontSize(14);
  pdf.text(c.legal_name || c.name, x, 14 + shift);
  pdf.setFont(font, "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(...QUIET);
  const lines = [
    companyAddressLine(c),
    [c.phone, c.email, c.website].filter(Boolean).join("  |  "),
    [c.tin ? `TIN ${c.tin}` : "", c.vrn ? `VRN ${c.vrn}` : ""].filter(Boolean).join("   "),
  ].filter(Boolean);
  lines.forEach((l, i) => pdf.text(l, x, 19 + shift + i * 4));
  const rule = 30 + shift * 2;
  pdf.setDrawColor(...GREEN2);
  pdf.setLineWidth(0.5);
  pdf.line(14, rule, W - 14, rule);
  return rule;
}

/** The document name in large green capitals, centred. No seal or status words on paper. */
function title(pdf: jsPDF, font: string, text: string, y: number) {
  const W = pdf.internal.pageSize.getWidth();
  pdf.setFont(font, "bold");
  pdf.setFontSize(19);
  pdf.setTextColor(...GREEN);
  pdf.text(text, W / 2, y, { align: "center" });
}

function footer(pdf: jsPDF, font: string, text: string) {
  const n = pdf.getNumberOfPages();
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(...LINE);
    pdf.setLineWidth(0.2);
    pdf.line(14, H - 12, W - 14, H - 12);
    pdf.setFont(font, "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...FAINT);
    pdf.text(text, 14, H - 8);
    pdf.text(`Page ${i} of ${n}`, W - 14, H - 8, { align: "right" });
  }
}

/** Label and value side by side in a compact block (label in grey, value in bold right next to it). */
function facts(pdf: jsPDF, font: string, rows: [string, string][], x: number, y: number, labelWidth: number) {
  pdf.setFontSize(8.8);
  rows.forEach(([k, v], i) => {
    pdf.setFont(font, "normal");
    pdf.setTextColor(...QUIET);
    pdf.text(k, x, y + i * 5);
    pdf.setFont(font, "bold");
    pdf.setTextColor(...INK);
    pdf.text(String(v), x + labelWidth, y + i * 5);
  });
}

/** A quotation (proforma invoice), invoice, delivery note or credit note as a PDF (A4). */
export async function documentPdf(data: DocData, today: string): Promise<ArrayBuffer> {
  const { pdf, font } = newPdf();
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const d = data.document;
  const kind = KINDS[slugFor(d.type)];
  const cur = d.currency;
  const isDN = d.type === "delivery_note";

  const top = await letterhead(pdf, font, data.company);
  title(pdf, font, kind.title, top + 11);

  // Bill to (left) and the document's details (right, label next to value).
  let y = top + 21;
  pdf.setFont(font, "bold");
  pdf.setFontSize(8);
  pdf.setTextColor(...QUIET);
  pdf.text(isDN ? "DELIVER TO" : "BILL TO", 14, y);
  pdf.setTextColor(...INK);
  pdf.setFontSize(10.5);
  pdf.text(data.customer.name, 14, y + 5.5);
  pdf.setFont(font, "normal");
  pdf.setFontSize(8.5);
  const cust = [[data.customer.address, data.customer.city].filter(Boolean).join(", "), [data.customer.phone, data.customer.email].filter(Boolean).join("  |  "),
    [data.customer.tin ? `TIN ${data.customer.tin}` : "", data.customer.vrn ? `VRN ${data.customer.vrn}` : ""].filter(Boolean).join("   ")].filter(Boolean);
  const custLines = cust.flatMap((l) => pdf.splitTextToSize(l, 90) as string[]);
  custLines.forEach((l, i) => pdf.text(l, 14, y + 10.5 + i * 4.2));

  const rev = Number(d.revision ?? 1);
  const rows: [string, string][] = [
    ["Number", `${d.number ?? "Draft"}${rev > 1 ? ` (Rev ${rev})` : ""}`],
    ["Date", dmy(d.issue_date)],
    ...(d.type === "invoice" && d.due_date ? [["Due date", dmy(d.due_date)] as [string, string]] : []),
    ...(d.type === "quotation" && d.valid_until ? [["Valid until", dmy(d.valid_until)] as [string, string]] : []),
    ...(d.reference ? [["Your reference", d.reference] as [string, string]] : []),
    ...(data.source?.number ? [[d.type === "credit_note" ? "For invoice" : "From", data.source.number] as [string, string]] : []),
    ...(data.project ? [["Project", data.project.name] as [string, string]] : []),
  ];
  const fx = W - 82;
  facts(pdf, font, rows, fx, y, 24);
  y = Math.max(y + 10.5 + custLines.length * 4.2, y + rows.length * 5) + 4;
  if (d.subject) {
    pdf.setFont(font, "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(...INK);
    pdf.text(d.subject, 14, y);
    pdf.setFont(font, "normal");
    y += 5;
  }

  // Lines: Description, Qty, Unit, Price, Amount (a delivery note: Description, Qty, Unit). The currency is on
  // the headings, the values are numbers. Discount is only on the total card.
  // The first column numbers the rows (1, 2, 3...); the numbers carry on across pages and the heading repeats.
  const head = isDN ? [["#", "Description", "Qty", "Unit"]] : [["#", "Description", "Qty", "Unit", `Price (${cur})`, `Amount (${cur})`]];
  const body = data.lines.map((l, i) =>
    isDN
      ? [String(i + 1), l.description, qty(l.quantity), l.unit || "-"]
      : [String(i + 1), l.description, qty(l.quantity), l.unit || "-", num(l.unit_price), num(d.vat_rate === null || d.vat_rate === undefined ? (d.prices_include_vat ? l.line_total : l.line_net) : l.line_total)],
  );
  autoTable(pdf, {
    startY: y + 1,
    head,
    body,
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font, fontSize: 8.8, cellPadding: 2.3, textColor: INK, lineColor: LINE, lineWidth: 0 },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
    alternateRowStyles: { fillColor: PAPER },
    showHead: "everyPage",
    columnStyles: isDN
      ? { 0: { halign: "center", cellWidth: 9 }, 2: { halign: "right", cellWidth: 24 }, 3: { cellWidth: 30 } }
      : { 0: { halign: "center", cellWidth: 9 }, 2: { halign: "right", cellWidth: 18 }, 3: { cellWidth: 24 }, 4: { halign: "right", cellWidth: 32 }, 5: { halign: "right", cellWidth: 36 } },
    didParseCell: (h) => {
      if (h.section !== "head") return;
      if (h.column.index === 0) h.cell.styles.halign = "center";
      else if (h.column.index > 1 && h.column.index !== 3) h.cell.styles.halign = "right";
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY ?? y + 20) + 6;

  // Total card: Total, Discount, Total after discount, VAT, Grand total (then paid and balance on invoices).
  // The currency is on the labels ("Total (TZS)"), the values are numbers only. Then the grand total in
  // words, and the status stamp under the card.
  if (!isDN) {
    const t = documentTotals(d);
    const c = ` (${cur})`;
    const card: [string, string, boolean][] = totalLines(t, cur).map((l) => [l.label, `${l.minus && l.value ? "- " : ""}${cardNumber(l.value)}`, Boolean(l.strong)]);
    if (d.type === "invoice" && Number(d.paid_total) > 0) card.push([`Paid${c}`, `- ${cardNumber(d.paid_total)}`, false]);
    if (d.type === "invoice" && Number(d.credited_total) > 0) card.push([`Credited${c}`, `- ${cardNumber(d.credited_total)}`, false]);
    if (d.type === "invoice" && (Number(d.paid_total) > 0 || Number(d.credited_total) > 0)) card.push([`Balance due${c}`, cardNumber(d.balance), true]);
    pdf.setFontSize(8);
    const words = pdf.splitTextToSize(amountInWords(t.grand, cur), 70) as string[];
    const cardH = card.length * 6.4 + 4 + 5 + words.length * 3.6 + 2;
    const stamp = documentStamp(d, today);
    const stampH = stamp ? 34 + stamp.lines.length * 8 : 0;
    if (y + cardH + stampH + 8 > H - 20) {
      pdf.addPage();
      y = 20;
    }
    const bx = W - 92;
    pdf.setFillColor(...PAPER);
    pdf.roundedRect(bx, y - 4, 78, cardH, 2, 2, "F");
    card.forEach(([k, v, strong], i) => {
      pdf.setFont(font, strong ? "bold" : "normal");
      pdf.setFontSize(strong ? 10 : 8.8);
      pdf.setTextColor(...(strong ? GREEN : INK));
      pdf.text(k, bx + 4, y + 1 + i * 6.4);
      pdf.text(v, W - 18, y + 1 + i * 6.4, { align: "right" });
    });
    const wy = y + card.length * 6.4 + 1;
    pdf.setDrawColor(...LINE);
    pdf.setLineWidth(0.2);
    pdf.line(bx + 4, wy - 2.5, W - 18, wy - 2.5);
    pdf.setFont(font, "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...QUIET);
    pdf.text("Total in words", bx + 4, wy + 0.5);
    pdf.setFont(font, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...INK);
    pdf.text(words, bx + 4, wy + 4.2);
    y = y - 4 + cardH + 5;

    // The stamp: a round seal with the document type, the real status in its exact words and the date of
    // that status; who and when (and why) under it for an answered quotation.
    if (stamp) {
      const size = 30;
      drawStatusStamp(pdf, font, { type: kind.label, word: stamp.word, date: stamp.date, color: STAMP_COLOR[stamp.tone] }, W - 14 - size - 4, y, size);
      y += size + 4;
      if (stamp.lines.length) {
        pdf.setFont(font, "normal");
        pdf.setFontSize(7.8);
        pdf.setTextColor(...INK);
        const under = stamp.lines.flatMap((l) => pdf.splitTextToSize(l, 78) as string[]);
        under.forEach((l, i) => pdf.text(l, W - 14, y + i * 3.8, { align: "right" }));
        y += under.length * 3.8 + 2;
      }
    }
  } else {
    // A delivery note: the company seal directly under the last item row (on the next page when the
    // rows end too low), dated with the delivery note's date.
    const size = 30;
    if (y + size > H - 20) {
      pdf.addPage();
      y = 20;
    }
    if (d.status !== "void") {
      drawDatedSeal(pdf, font, data.company, data.signer?.seal, d.issue_date, W - 14 - size, y - 2, size);
      y += size + 2;
    }
    if (d.delivered_to) {
      pdf.setFont(font, "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(...INK);
      pdf.text(`Received by ${d.delivered_to}${d.delivered_at ? ` on ${dmy(d.delivered_at)}` : ""}.`, 14, y);
      y += 8;
    }
  }

  // Payment details, terms and conditions.
  const block = (heading: string, text: string | null | undefined) => {
    if (!text) return;
    pdf.setFont(font, "normal");
    pdf.setFontSize(8.5);
    const wrapped = pdf.splitTextToSize(text, W - 28) as string[];
    if (y + 8 + wrapped.length * 4 > H - 52) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont(font, "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...GREEN2);
    pdf.text(heading.toUpperCase(), 14, y);
    pdf.setFont(font, "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...INK);
    pdf.text(wrapped, 14, y + 4.5);
    y += 6 + wrapped.length * 4 + 2;
  };
  if (d.type === "invoice" || d.type === "quotation") block("Payment details", data.company.payment_details);
  // A quotation's first line says how long it is valid, worked out from its valid-until date.
  block("Terms and conditions", printedTerms(d));
  if (d.status === "void") block("Void", d.void_reason ? `This document is void: ${d.void_reason}` : "This document is void.");

  // Bottom: QR code on the left, signature on the right.
  let sy = Math.max(y + 4, H - 50);
  if (sy + 34 > H - 12) {
    pdf.addPage();
    sy = H - 50;
  }
  if (data.publicUrl) {
    // Opens this exact document; ?via=qr records that it was opened from the QR code.
    const code = await QRCode.toDataURL(`${data.publicUrl}?via=qr`, { margin: 0, width: 240, color: { dark: "#0f3d34", light: "#ffffff" } });
    pdf.addImage(code, "PNG", 14, sy, 26, 26);
    pdf.setFont(font, "normal");
    pdf.setFontSize(6.8);
    pdf.setTextColor(...QUIET);
    pdf.text(pdf.splitTextToSize(qrCaption(kind.label), 30) as string[], 14, sy + 29.5);
  }
  const sx = W - 78;
  const signer = data.signer;
  // Invoices: the company seal to the left of the director's signature.
  if (d.type === "invoice" && d.status !== "void") drawDatedSeal(pdf, font, data.company, signer?.seal, d.issue_date, sx - 33, sy - 5, 30);
  if (signer?.signature && !isDN) {
    try {
      const { w, h } = fit(pdf, signer.signature, 56, 14);
      pdf.addImage(signer.signature, imageFormat(signer.signature), sx, sy + 18 - h, w, h);
    } catch {
      // A signature that cannot be read is left off.
    }
  }
  pdf.setDrawColor(...QUIET);
  pdf.setLineWidth(0.2);
  pdf.line(sx, sy + 19, W - 14, sy + 19);
  pdf.setFont(font, "normal");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...QUIET);
  if (isDN) {
    pdf.text("Received by (name and signature)", sx, sy + 23);
  } else if (signer?.name) {
    // The director's name only: no title or position.
    pdf.setFont(font, "bold");
    pdf.setTextColor(...INK);
    pdf.text(signer.name, sx, sy + 23);
  } else {
    pdf.text("Authorised signature", sx, sy + 23);
  }

  footer(pdf, font, `${kind.label} ${d.number ?? "(draft)"}${rev > 1 ? ` Rev ${rev}` : ""} · ${data.company.legal_name || data.company.name} · Generated by Accounts`);
  return pdf.output("arraybuffer");
}

/** What a receipt prints (from the database; the same shape for the app, the email and the public page). */
export type ReceiptData = {
  company: DocData["company"];
  customer: DocData["customer"];
  payment: { receipt_number: string | null; payment_date: string; amount: number; currency: string; method: string; reference: string | null; unallocated: number; status: string };
  /** Each paid invoice: what this payment put on it, what was still owed after it, and its public link. */
  lines: { number: string | null; amount: number; outstanding: number; url: string | null }[];
  /** The director's signature from the settings. A receipt carries no seal. */
  signer: { name: string | null; signature: string | null } | null;
  /** This receipt's public page (the QR code). */
  publicUrl: string | null;
};

/**
 * A payment receipt: receipt number with the payment reference under it, the paid invoices (each a link
 * to its public page) with the amount received and what is still owed, the status stamp, then the QR code
 * and the authorised signature.
 */
export async function receiptPdf(data: ReceiptData, today: string): Promise<ArrayBuffer> {
  const { pdf, font } = newPdf();
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const p = data.payment;
  const cur = p.currency;
  // A larger logo than the 42 x 15 mm box, in proportion.
  const top = await letterhead(pdf, font, data.company, { w: 62, h: 22 });
  title(pdf, font, "RECEIPT", top + 11);
  let y = top + 22;
  const rows: [string, string][] = [
    ["Receipt number", p.receipt_number ?? "Pending"],
    ["Reference number", p.reference?.trim() || "-"],
    ["Date", dmy(p.payment_date)],
    ["Received from", data.customer.name],
    ["Amount", money(p.amount, cur)],
    ["Method", METHODS[p.method] ?? p.method],
  ];
  pdf.setFontSize(10);
  rows.forEach(([k, v], i) => {
    pdf.setFont(font, "normal");
    pdf.setTextColor(...QUIET);
    pdf.text(k, 14, y + i * 7);
    pdf.setFont(font, "bold");
    pdf.setTextColor(...INK);
    pdf.text(v, 50, y + i * 7);
  });
  y += rows.length * 7 + 6;

  // #, Paid invoice(s), Amount received, Outstanding balance: the currency on the headings, numbers in the
  // cells. The invoice number links to the invoice's public page.
  const credit = Number(p.unallocated) > 0;
  const body = [
    ...data.lines.map((l) => [l.number ?? "Invoice", num(l.amount), num(l.outstanding)]),
    ...(credit ? [["Kept as credit for the next invoice", num(p.unallocated), "-"]] : []),
  ].map((r, i) => [String(i + 1), ...r]);
  autoTable(pdf, {
    startY: y,
    head: [["#", data.lines.length > 1 ? "Paid invoices" : "Paid invoice", `Amount received (${cur})`, `Outstanding balance (${cur})`]],
    body,
    showHead: "everyPage",
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font, fontSize: 9, cellPadding: 2.4, textColor: INK },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: { 0: { halign: "center", cellWidth: 9 }, 2: { halign: "right", cellWidth: 46 }, 3: { halign: "right", cellWidth: 50 } },
    didParseCell: (h) => {
      if (h.section === "head") {
        if (h.column.index === 0) h.cell.styles.halign = "center";
        if (h.column.index > 1) h.cell.styles.halign = "right";
      }
      if (h.section === "body" && h.column.index === 1 && data.lines[h.row.index]?.url) {
        h.cell.styles.textColor = GREEN2;
        h.cell.styles.fontStyle = "bold";
      }
    },
    didDrawCell: (h) => {
      const url = h.section === "body" && h.column.index === 1 ? data.lines[h.row.index]?.url : null;
      if (!url) return;
      // The invoice number opens the invoice (no sign-in); underlined so it reads as a link.
      pdf.link(h.cell.x, h.cell.y, h.cell.width, h.cell.height, { url });
      const text = String(h.cell.text[0] ?? "");
      const tx = h.cell.x + h.cell.padding("left");
      const ty = h.cell.y + h.cell.height / 2 + 1.6;
      pdf.setDrawColor(...GREEN2);
      pdf.setLineWidth(0.2);
      pdf.line(tx, ty, tx + pdf.getTextWidth(text), ty);
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY ?? y + 20) + 8;
  if (y + 34 > H - 52) {
    pdf.addPage();
    y = 20;
  }
  // The round status stamp: RECEIPT, PAID (or PENDING) and the payment date.
  const paid = p.status === "confirmed";
  drawStatusStamp(pdf, font, { type: "Receipt", word: paid ? "Paid" : p.status === "rejected" ? "Rejected" : "Pending", date: dmy(p.payment_date), color: STAMP_COLOR[paid ? "success" : p.status === "rejected" ? "danger" : "neutral"] }, W - 14 - 30 - 4, y - 2, 30);
  y += 32;

  // Bottom: the QR code (this receipt, no sign-in) on the left, the authorised signature on the right.
  let sy = Math.max(y + 4, H - 50);
  if (sy + 34 > H - 12) {
    pdf.addPage();
    sy = H - 50;
  }
  if (data.publicUrl) {
    const code = await QRCode.toDataURL(`${data.publicUrl}?via=qr`, { margin: 0, width: 240, color: { dark: "#0f3d34", light: "#ffffff" } });
    pdf.addImage(code, "PNG", 14, sy, 26, 26);
    pdf.setFont(font, "normal");
    pdf.setFontSize(6.8);
    pdf.setTextColor(...QUIET);
    pdf.text(pdf.splitTextToSize(qrCaption("Receipt"), 30) as string[], 14, sy + 29.5);
  }
  const sx = W - 78;
  if (data.signer?.signature) {
    try {
      const { w, h } = fit(pdf, data.signer.signature, 56, 14);
      pdf.addImage(data.signer.signature, imageFormat(data.signer.signature), sx, sy + 18 - h, w, h);
    } catch {
      // A signature that cannot be read is left off.
    }
  }
  pdf.setDrawColor(...QUIET);
  pdf.setLineWidth(0.2);
  pdf.line(sx, sy + 19, W - 14, sy + 19);
  pdf.setFont(font, "normal");
  pdf.setFontSize(7.5);
  pdf.setTextColor(...QUIET);
  pdf.text("Authorised signature", sx, sy + 23);

  const company = data.company.legal_name || data.company.name;
  footer(pdf, font, `Receipt ${p.receipt_number ?? ""} · ${company} · Generated by Accounts · ${dmy(today)}`);
  return pdf.output("arraybuffer");
}

/** A customer's statement of account. */
export async function statementPdf(
  data: { company: DocData["company"]; customer: DocData["customer"] & { currency: string }; from: string; to: string; rows: { entry_date: string; kind: string; number: string | null; description: string; debit: number | null; credit: number | null; balance: number }[] },
  today: string,
): Promise<ArrayBuffer> {
  const { pdf, font } = newPdf();
  const W = pdf.internal.pageSize.getWidth();
  const top = await letterhead(pdf, font, data.company);
  title(pdf, font, "STATEMENT OF ACCOUNT", top + 11);
  pdf.setFontSize(10);
  pdf.setTextColor(...INK);
  pdf.setFont(font, "bold");
  pdf.text(data.customer.name, 14, top + 22);
  pdf.setFont(font, "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...QUIET);
  pdf.text(`${dmy(data.from)} to ${dmy(data.to)}`, W - 14, top + 22, { align: "right" });
  const last = data.rows[data.rows.length - 1];
  autoTable(pdf, {
    startY: top + 28,
    head: [["Date", "Entry", "Number", "Details", "Debit", "Credit", "Balance"]],
    body: data.rows.map((r) => [dmy(r.entry_date), r.kind === "opening" ? "" : r.kind.replace("_", " "), r.number ?? "", r.description, r.debit ? num(r.debit) : "", r.credit ? num(r.credit) : "", num(r.balance)]),
    theme: "plain",
    margin: { left: 14, right: 14 },
    styles: { font, fontSize: 8.5, cellPadding: 2.2, textColor: INK },
    headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right", fontStyle: "bold" } },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const y = ((pdf as any).lastAutoTable?.finalY ?? 100) + 8;
  pdf.setFont(font, "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(...GREEN);
  pdf.text(`Balance due: ${money(last?.balance ?? 0, data.customer.currency)}`, W - 14, y, { align: "right" });
  footer(pdf, font, `Statement · ${data.customer.name} · ${data.company.legal_name || data.company.name} · Generated by Accounts · ${dmy(today)}`);
  return pdf.output("arraybuffer");
}
