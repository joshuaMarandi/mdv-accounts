import "server-only";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Where the company logo goes; the mailer puts the logo there (inline image) or empties it. */
export const LOGO_SLOT = "<!--company-logo-->";

export type EmailButton = { label: string; url: string; tone?: "primary" | "danger" | "outline" };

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
  brand = "MDV Vehicle Fleet Limited",
}: {
  heading: string;
  greeting: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  buttons?: EmailButton[];
  note?: string;
  /** A small block of facts after the opening lines, one per line ("Quotation amount", "TZS 7,000,000"). */
  details?: [string, string][];
  /** The company name shown in the header. */
  brand?: string;
}) {
  const all: EmailButton[] = [...(button ? [{ ...button, tone: "primary" as const }] : []), ...(buttons ?? [])];
  const para = (p: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#17211e">${esc(p)}</p>`;
  const facts = details?.length
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 16px;background:#f4f3ee;border-radius:10px;width:100%"><tr><td style="padding:12px 16px">${details
        .map(([k, v]) => `<p style="margin:0 0 4px;font-size:15px;line-height:22px;color:#17211e"><span style="color:#55625e">${esc(k)}:</span> <strong>${esc(v)}</strong></p>`)
        .join("")}</td></tr></table>`
    : "";
  // The first paragraph, then the details block, then the rest.
  const body = paragraphs.length ? `${para(paragraphs[0]!)}${facts}${paragraphs.slice(1).map(para).join("")}` : facts;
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
<tr><td style="background:#0f3d34;height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:20px 24px 14px;border-bottom:1.5px solid #0f5c4d">${LOGO_SLOT}<span style="font-size:17px;font-weight:700;color:#17211e">${esc(brand)}</span></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 14px;font-size:20px;line-height:26px;color:#0f3d34">${esc(heading)}</h1>
<p style="margin:0 0 14px;font-size:15px;color:#17211e">${esc(greeting)}</p>
${body}${cta}
${note ? `<p style="margin:0;font-size:12px;line-height:18px;color:#55625e">${esc(note)}</p>` : ""}
</td></tr></table>
<p style="margin:14px 0 0;font-size:12px;color:#969e9b">MDV Vehicle Fleet Limited, Dar es Salaam</p>
</td></tr></table></body></html>`;
  const text = [
    heading,
    "",
    greeting,
    "",
    ...paragraphs.slice(0, 1),
    ...(details?.length ? ["", ...details.map(([k, v]) => `${k}: ${v}`), ""] : []),
    ...paragraphs.slice(1),
    ...all.flatMap((b) => ["", `${b.label}: ${b.url}`]),
    ...(note ? ["", note] : []),
  ].join("\n");
  return { html, text };
}
