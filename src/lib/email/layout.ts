import "server-only";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Where the company logo goes; the mailer puts the logo there (inline image) or empties it. */
export const LOGO_SLOT = "<!--company-logo-->";
/** Where the company name goes when the message does not name it; the mailer fills it in from the settings. */
export const COMPANY_SLOT = "<!--company-name-->";
/** Where the company's address, phone, email and TIN go in the header; the mailer fills them in. */
export const DETAILS_SLOT = "<!--company-details-->";
/** Where the footer's contact line goes (info email | phone | website, as links); the mailer fills it in. */
export const FOOTER_SLOT = "<!--company-footer-->";
/** The same contact line in the plain-text version. */
export const FOOTER_TEXT_SLOT = "{{company-footer}}";

export type EmailButton = { label: string; url: string; tone?: "primary" | "danger" | "outline" };

/** A table of items after the details block: headings, rows (a cell may be a link), right-aligned columns. */
export type EmailTable = { head: string[]; rows: (string | { text: string; url: string | null })[][]; right?: number[] };

const BUTTON: Record<NonNullable<EmailButton["tone"]>, { bg: string; fg: string; border: string }> = {
  primary: { bg: "#0f5c4d", fg: "#ffffff", border: "#0f5c4d" },
  danger: { bg: "#8a1c12", fg: "#ffffff", border: "#8a1c12" },
  outline: { bg: "#ffffff", fg: "#0f5c4d", border: "#0f5c4d" },
};

/**
 * The MDV email: a dark green bar, the company logo and name, the message, solid buttons, a quiet footer.
 * Table layout and inline styles so it shows the same in Gmail, Outlook and phones.
 */
export function brandedEmail({
  heading,
  greeting,
  paragraphs,
  button,
  buttons,
  note,
  details,
  table,
  brand,
}: {
  /** The title above the greeting; customer emails about a document have none. */
  heading?: string;
  greeting: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  buttons?: EmailButton[];
  note?: string;
  /** A small block of facts after the opening lines, one per line ("Total", "TZS 7,000,000"); a list for several values. */
  details?: [string, string | string[]][];
  /** Items listed after the details block, numbered in the first column. */
  table?: EmailTable;
  /** The company name shown in the header (from the settings when not given). */
  brand?: string;
}) {
  const all: EmailButton[] = [...(button ? [{ ...button, tone: "primary" as const }] : []), ...(buttons ?? [])];
  // **text** is set in bold (the document reference in the opening sentence).
  const rich = (p: string) => esc(p).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const plain = (p: string) => p.replace(/\*\*(.+?)\*\*/g, "$1");
  const para = (p: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#17211e">${rich(p)}</p>`;
  const facts = details?.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 16px;background:#f4f3ee;border-radius:10px;width:100%"><tr><td style="padding:12px 16px">${details
        .map(([k, v]) =>
          Array.isArray(v)
            ? `<p style="margin:0 0 2px;font-size:15px;line-height:22px;color:#55625e">${esc(k)}:</p><ul style="margin:0 0 6px;padding-left:20px">${v.map((x) => `<li style="font-size:15px;line-height:22px;color:#17211e;font-weight:700">${esc(x)}</li>`).join("")}</ul>`
            : `<p style="margin:0 0 4px;font-size:15px;line-height:22px;color:#17211e"><span style="color:#55625e">${esc(k)}:</span> <strong>${esc(v)}</strong></p>`,
        )
        .join("")}</td></tr></table>`
    : "";
  const cellText = (c: string | { text: string; url: string | null }) => (typeof c === "string" ? c : c.text);
  const right = new Set(table?.right ?? []);
  const grid = table?.rows.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 16px;width:100%;border-collapse:collapse;font-size:14px;line-height:20px">
<tr>${["#", ...table.head].map((h, i) => `<th style="background:#0f3d34;color:#ffffff;font-weight:700;padding:8px 10px;text-align:${i === 0 ? "center" : right.has(i - 1) ? "right" : "left"}">${esc(h)}</th>`).join("")}</tr>
${table.rows
  .map(
    (r, n) =>
      `<tr style="background:${n % 2 ? "#f4f3ee" : "#ffffff"}"><td style="padding:8px 10px;text-align:center;color:#17211e">${n + 1}</td>${r
        .map((c, i) => {
          const align = right.has(i) ? "right" : "left";
          const inner = typeof c !== "string" && c.url ? `<a href="${esc(c.url)}" style="color:#0f5c4d;font-weight:700;text-decoration:underline">${esc(c.text)}</a>` : esc(cellText(c));
          return `<td style="padding:8px 10px;text-align:${align};color:#17211e">${inner}</td>`;
        })
        .join("")}</tr>`,
  )
  .join("")}</table>`
    : "";
  // The first paragraph, then the details block and the table, then the rest.
  const body = paragraphs.length ? `${para(paragraphs[0]!)}${facts}${grid}${paragraphs.slice(1).map(para).join("")}` : `${facts}${grid}`;
  const cta = all.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 18px"><tr>${all
        .map((b) => {
          const c = BUTTON[b.tone ?? "primary"];
          return `<td style="padding:0 8px 8px 0"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="background:${c.bg};border:2px solid ${c.border};border-radius:10px"><a href="${esc(b.url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:${c.fg};text-decoration:none">${esc(b.label)}</a></td></tr></table></td>`;
        })
        .join("")}</tr></table>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f4f3ee;font-family:'DM Sans',Segoe UI,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f3ee;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dddcd4;border-radius:14px;overflow:hidden">
<tr><td style="background:#0f3d34;height:6px;line-height:6px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:20px 24px 16px;border-bottom:1.5px solid #0f5c4d">
<table role="presentation" cellspacing="0" cellpadding="0"><tr>
<td valign="middle">${LOGO_SLOT}</td>
<td valign="middle"><p style="margin:0;font-size:17px;line-height:22px;font-weight:700;color:#17211e">${brand ? esc(brand) : COMPANY_SLOT}</p>${DETAILS_SLOT}</td>
</tr></table></td></tr>
<tr><td style="padding:24px">
${heading ? `<h1 style="margin:0 0 14px;font-size:20px;line-height:26px;color:#0f3d34">${esc(heading)}</h1>` : ""}
<p style="margin:0 0 14px;font-size:15px;color:#17211e">${esc(greeting)}</p>
${body}${cta}
${note ? `<p style="margin:0;font-size:12px;line-height:18px;color:#55625e">${esc(note)}</p>` : ""}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;line-height:17px;font-weight:700;color:#55625e;text-align:center">Sent by ${brand ? esc(brand) : COMPANY_SLOT}</p>
<p style="margin:2px 0 0;font-size:12px;line-height:17px;color:#969e9b;text-align:center">${FOOTER_SLOT}</p>
</td></tr></table></body></html>`;
  const text = [
    ...(heading ? [heading, ""] : []),
    greeting,
    "",
    ...paragraphs.slice(0, 1).map(plain),
    ...(details?.length ? ["", ...details.flatMap(([k, v]) => (Array.isArray(v) ? [`${k}:`, ...v.map((x) => `- ${x}`)] : [`${k}: ${v}`])), ""] : []),
    ...(table?.rows.length
      ? [
          table.head.join(" | "),
          ...table.rows.map((r, n) => `${n + 1}. ${r.map((c) => (typeof c !== "string" && c.url ? `${c.text} (${c.url})` : cellText(c))).join(" | ")}`),
          "",
        ]
      : []),
    ...paragraphs.slice(1).map(plain),
    ...all.flatMap((b) => ["", `${b.label}: ${b.url}`]),
    ...(note ? ["", note] : []),
    "",
    "--",
    `Sent by ${brand ?? COMPANY_SLOT}`,
    FOOTER_TEXT_SLOT,
  ].join("\n");
  return { html, text };
}
