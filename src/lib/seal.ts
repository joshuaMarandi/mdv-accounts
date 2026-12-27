/**
 * The company seal (muhuri), drawn by the system like the rubber stamp: a blue double ring, the company
 * name along the top, the city and country along the bottom, a star on each side, and in the middle the
 * document's own date in red with the P.O. Box under it. Because it is drawn, the date is always the date
 * of the document (the invoice date, or the payment date on a receipt), never a fixed one.
 */

export const SEAL_BLUE = "#1f2f9c";
export const SEAL_RED = "#d0302f";

export type SealText = { top: string; bottom: string; middle: string | null };

type CompanyLike = { name: string; legal_name?: string | null; address?: string | null; city?: string | null; country?: string | null };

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
  const box = c.address?.match(/p\.?\s*o\.?\s*box\s*\d+/i)?.[0];
  const middle = box ? `P.O.Box ${box.replace(/\D+/g, "")}` : null;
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
<path id="${id}-top" d="M ${c - rt},${c} A ${rt} ${rt} 0 0 1 ${c + rt},${c}"/>
<path id="${id}-bottom" d="M ${c - rb},${c} A ${rb} ${rb} 0 0 0 ${c + rb},${c}"/>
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
