/**
 * The company seal (muhuri), drawn by the system like the rubber stamp: a blue double ring, the company
 * name along the top, the city and country along the bottom, a star on each side, and in the middle the
 * document's own date in red with the P.O. Box under it. Because it is drawn, the date is always the date
 * of the document (the invoice date, or the payment date on a receipt), never a fixed one.
 */

export const SEAL_BLUE = "#1f2f9c";
export const SEAL_RED = "#d0302f";

export type SealText = { top: string; bottom: string; middle: string | null };

type CompanyLike = { name: string; legal_name?: string | null; address?: string | null; po_box?: string | null; city?: string | null; country?: string | null };

/** The words on the seal, from the company details in the settings. */
export function sealText(c: CompanyLike): SealText {
  const name = (c.legal_name?.trim() || c.name || "").toUpperCase();
  const top = name
    .replace(/\bCOMPANY\s+LIMITED\b/, "CO. LTD")
    .replace(/\bLIMITED\b/, "LTD")
    .replace(/\s+/g, " ")
    .trim();
  const bottom = [c.city, c.country]
    .map((s) => s?.trim().toUpperCase())
    .filter(Boolean)
    .join("-");
  // The P.O. Box under the date: the P.O. Box field in the company details; for older settings, a
  // "P.O. Box 705" (or "S.L.P. 705") written in the address.
  const field = c.po_box?.trim().replace(/^(p\.?\s*o\.?\s*)?box\s*/i, "");
  const box = field ? null : c.address?.match(/(?:p\.?\s*o\.?\s*)?box\s*(\d+)|s\.?\s*l\.?\s*p\.?\s*(\d+)/i);
  const number = field || (box ? (box[1] ?? box[2]) : null);
  const middle = number ? `P.O.Box ${number.toUpperCase()}` : null;
  return { top, bottom: bottom || "TANZANIA", middle };
}

/** The date in the middle of the seal: "26 DEC 2026". */
export function sealDate(iso: string | null | undefined): string {
  const d = iso ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso) : new Date();
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })
    .format(d)
    .toUpperCase();
}

/** Sizes as parts of the outer radius, shared by the PDF and the on-screen seal so they look the same. */
export const SEAL = {
  ring2: 0.93,
  inner: 0.64,
  topBaseline: 0.71,
  bottomBaseline: 0.86,
  cap: 0.135,
  /** Most of the circle each text may use, in degrees. */
  topSpan: 196,
  bottomSpan: 128,
  dateSize: 0.155,
  boxSize: 0.13,
} as const;

/** An SVG arc path for text: over the top (clockwise) or along the bottom (left to right), centred, spanning `span` degrees. */
function arcPath(c: number, r: number, span: number, top: boolean): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a0 = top ? -90 - span / 2 : 90 + span / 2;
  const a1 = top ? -90 + span / 2 : 90 - span / 2;
  const p = (a: number) => `${(c + r * Math.cos(rad(a))).toFixed(2)},${(c + r * Math.sin(rad(a))).toFixed(2)}`;
  return `M ${p(a0)} A ${r} ${r} 0 ${span > 180 ? 1 : 0} ${top ? 1 : 0} ${p(a1)}`;
}

/** The seal as SVG (viewBox 0 0 200 200), for the screen. */
export function sealSvg(t: SealText, date: string, id = "seal"): string {
  const c = 100;
  const R = 96;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fs = (SEAL.cap / 0.7) * R;
  const rt = SEAL.topBaseline * R;
  const rb = SEAL.bottomBaseline * R;
  // Text set along an arc: squeezed to fit when it is longer than the arc allows.
  const fitted = (text: string, r: number, span: number) => {
    const natural = text.length * fs * 0.66;
    const max = (Math.PI * r * span) / 180;
    return natural > max ? ` textLength="${max.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : "";
  };
  const star = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    const sx = c + ((SEAL.topBaseline + SEAL.bottomBaseline) / 2) * R * Math.cos(a);
    const sy = c + ((SEAL.topBaseline + SEAL.bottomBaseline) / 2) * R * Math.sin(a) - fs * 0.05;
    const pts = Array.from({ length: 10 }, (_, i) => {
      const rr = i % 2 === 0 ? 5 : 2.1;
      const aa = -Math.PI / 2 + (i * Math.PI) / 5;
      return `${(sx + rr * Math.cos(aa)).toFixed(2)},${(sy + rr * Math.sin(aa)).toFixed(2)}`;
    }).join(" ");
    return `<polygon points="${pts}" fill="${SEAL_BLUE}"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="Company seal, ${esc(date)}">
<defs>
<path id="${id}-top" d="${arcPath(c, rt, SEAL.topSpan + 30, true)}"/>
<path id="${id}-bottom" d="${arcPath(c, rb, SEAL.bottomSpan + 30, false)}"/>
</defs>
<g fill="none" stroke="${SEAL_BLUE}">
<circle cx="${c}" cy="${c}" r="${R}" stroke-width="2.6"/>
<circle cx="${c}" cy="${c}" r="${SEAL.ring2 * R}" stroke-width="1.4"/>
<circle cx="${c}" cy="${c}" r="${SEAL.inner * R}" stroke-width="1.8"/>
</g>
<g fill="${SEAL_BLUE}" font-family="'DM Sans',Arial,sans-serif" font-weight="700" font-size="${fs.toFixed(1)}">
<text><textPath href="#${id}-top" startOffset="50%" text-anchor="middle"${fitted(t.top, rt, SEAL.topSpan)}>${esc(t.top)}</textPath></text>
<text><textPath href="#${id}-bottom" startOffset="50%" text-anchor="middle"${fitted(t.bottom, rb, SEAL.bottomSpan)}>${esc(t.bottom)}</textPath></text>
</g>
${star(180 - (180 - SEAL.bottomSpan) / 4)}${star((180 - SEAL.bottomSpan) / 4)}
<text x="${c}" y="${c + (t.middle ? 2 : 7)}" text-anchor="middle" fill="${SEAL_RED}" font-family="'DM Sans',Arial,sans-serif" font-weight="700" font-size="${(SEAL.dateSize * R).toFixed(1)}">${esc(date)}</text>
${t.middle ? `<text x="${c}" y="${c + 32}" text-anchor="middle" fill="${SEAL_BLUE}" font-family="'DM Sans',Arial,sans-serif" font-weight="500" font-size="${(SEAL.boxSize * R).toFixed(1)}">${esc(t.middle)}</text>` : ""}
</svg>`;
}

/**
 * The round status stamp under the grand total, drawn by the system (never an image): a double ring, the
 * document type round the top, the exact status on a solid band across the middle, the date of that
 * status round the bottom, and a star on each side. One solid colour per status.
 */
export const STAMP = {
  ring2: 0.9,
  inner: 0.62,
  topBaseline: 0.69,
  bottomBaseline: 0.84,
  cap: 0.15,
  topSpan: 150,
  bottomSpan: 120,
  bandHalf: 0.17,
  bandWidth: 1.56,
  word: 0.2,
} as const;

/** Where the side stars sit (degrees below the horizontal): under the band, beside the date. */
export const STAMP_STAR = 26;

export function statusStampSvg(p: { type: string; word: string; date: string; color: string; id?: string }): string {
  const c = 100;
  const R = 96;
  const id = p.id ?? "stamp";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fs = (STAMP.cap / 0.7) * R;
  const rt = STAMP.topBaseline * R;
  const rb = STAMP.bottomBaseline * R;
  const fitted = (text: string, r: number, span: number) => {
    const natural = text.length * fs * 0.68;
    const max = (Math.PI * r * span) / 180;
    return natural > max ? ` textLength="${max.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` : "";
  };
  const star = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    const rr = ((STAMP.topBaseline + STAMP.bottomBaseline) / 2) * R;
    const sx = c + rr * Math.cos(a);
    const sy = c + rr * Math.sin(a);
    const pts = Array.from({ length: 10 }, (_, i) => {
      const k = i % 2 === 0 ? 5.5 : 2.3;
      const b = -Math.PI / 2 + (i * Math.PI) / 5;
      return `${(sx + k * Math.cos(b)).toFixed(2)},${(sy + k * Math.sin(b)).toFixed(2)}`;
    }).join(" ");
    return `<polygon points="${pts}" fill="${p.color}"/>`;
  };
  const word = p.word.toUpperCase();
  const bw = STAMP.bandWidth * R;
  const bh = STAMP.bandHalf * 2 * R;
  const wordSize = Math.min(STAMP.word * R, ((bw - 16) / Math.max(word.length, 1)) * 1.45);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-label="${esc(word)}, ${esc(p.date)}">
<defs>
<path id="${id}-top" d="${arcPath(c, rt, STAMP.topSpan + 30, true)}"/>
<path id="${id}-bottom" d="${arcPath(c, rb, STAMP.bottomSpan + 30, false)}"/>
</defs>
<g fill="none" stroke="${p.color}">
<circle cx="${c}" cy="${c}" r="${R}" stroke-width="3"/>
<circle cx="${c}" cy="${c}" r="${STAMP.ring2 * R}" stroke-width="1.4"/>
<circle cx="${c}" cy="${c}" r="${STAMP.inner * R}" stroke-width="1.6"/>
</g>
<g fill="${p.color}" font-family="'DM Sans',Arial,sans-serif" font-weight="700" font-size="${fs.toFixed(1)}" letter-spacing="1">
<text><textPath href="#${id}-top" startOffset="50%" text-anchor="middle"${fitted(p.type.toUpperCase(), rt, STAMP.topSpan)}>${esc(p.type.toUpperCase())}</textPath></text>
<text><textPath href="#${id}-bottom" startOffset="50%" text-anchor="middle"${fitted(p.date, rb, STAMP.bottomSpan)}>${esc(p.date)}</textPath></text>
</g>
${star(180 - STAMP_STAR)}${star(STAMP_STAR)}
<rect x="${c - bw / 2}" y="${c - bh / 2}" width="${bw}" height="${bh}" fill="${p.color}"/>
<text x="${c}" y="${c + wordSize * 0.36}" text-anchor="middle" fill="#ffffff" font-family="'DM Sans',Arial,sans-serif" font-weight="800" font-size="${wordSize.toFixed(1)}" letter-spacing="1">${esc(word)}</text>
</svg>`;
}
