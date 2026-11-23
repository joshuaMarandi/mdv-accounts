import "server-only";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The MDV email: dark green header with the name, the message, one amber button, a quiet footer.
 * Table layout and inline styles so it shows the same in Gmail, Outlook and phones.
 */
export function brandedEmail({ heading, greeting, paragraphs, button, note }: { heading: string; greeting: string; paragraphs: string[]; button?: { label: string; url: string }; note?: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#17211e">${esc(p)}</p>`).join("");
  const cta = button
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 18px"><tr><td style="background:#d98b1f;border-radius:10px"><a href="${esc(button.url)}" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:600;color:#2a1b00;text-decoration:none">${esc(button.label)}</a></td></tr></table>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f4f3ee;font-family:Segoe UI,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f3ee;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dddcd4;border-radius:14px;overflow:hidden">
<tr><td style="background:#0f3d34;padding:20px 24px"><span style="font-size:18px;font-weight:700;color:#ffffff">MDV Accounts</span><div style="margin-top:8px;width:48px;height:3px;background:#d98b1f"></div></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 14px;font-size:20px;line-height:26px;color:#0f3d34">${esc(heading)}</h1>
<p style="margin:0 0 14px;font-size:15px;color:#17211e">${esc(greeting)}</p>
${body}${cta}
${note ? `<p style="margin:0;font-size:12px;line-height:18px;color:#55625e">${esc(note)}</p>` : ""}
</td></tr></table>
<p style="margin:14px 0 0;font-size:12px;color:#55625e">MDV Company Limited, Dar es Salaam</p>
</td></tr></table></body></html>`;
  const text = [heading, "", greeting, "", ...paragraphs, ...(button ? ["", `${button.label}: ${button.url}`] : []), ...(note ? ["", note] : [])].join("\n");
  return { html, text };
}
