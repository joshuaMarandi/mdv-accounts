"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/email/mailer";
import { brandedEmail } from "@/lib/email/layout";
import { appUrl, authLink } from "@/lib/app-url";

/** Sends a password reset email. Always reports success, so the form never reveals who has an account. */
export async function requestPasswordReset(email: string): Promise<{ ok: true }> {
  const address = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return { ok: true };
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: address });
    if (error || !data?.properties?.hashed_token) return { ok: true };
    const { data: profile } = await admin.from("profiles").select("full_name, is_active").eq("id", data.user.id).maybeSingle();
    const p = profile as { full_name: string; is_active: boolean } | null;
    if (p && !p.is_active) return { ok: true };
    const mail = brandedEmail({
      heading: "Set a new password",
      greeting: `Hello ${p?.full_name?.split(" ")[0] || "there"},`,
      paragraphs: ["Someone asked to reset the password of your MDV Accounts account. Use the button to choose a new one. The link works once and expires within an hour."],
      button: { label: "Choose a new password", url: authLink(await appUrl(), data.properties.hashed_token, "recovery") },
      note: "If you did not ask for this, ignore this email; your password stays as it is.",
    });
    const sent = await sendMail({ to: address, subject: "Reset your MDV Accounts password", ...mail, noCc: true }); // a sign-in link: never copied to a shared mailbox
    if (!sent.ok) console.error("[password reset] email failed:", sent.error);
  } catch (e) {
    console.error("[password reset]", (e as Error).message);
  }
  return { ok: true };
}
