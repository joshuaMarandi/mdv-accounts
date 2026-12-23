"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/auth/session";
import { sendMail } from "@/lib/email/mailer";
import { brandedEmail } from "@/lib/email/layout";
import { appUrl, authLink } from "@/lib/app-url";
import { friendly, type ActionResult } from "@/lib/actions";

const inviteSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the person's name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  job_title: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  roles: z.array(z.string().uuid()).min(1, "Give at least one role"),
});
export type InviteValues = z.input<typeof inviteSchema>;

/**
 * Invites a staff member: makes their account in this company, gives the roles, and emails a link to
 * choose a password. Only someone who may add users can do it; roles are given with their own session,
 * so the database checks that too.
 */
export async function inviteUser(values: InviteValues): Promise<ActionResult<{ emailed: boolean }>> {
  const session = await requireSession();
  if (!session.can("settings.users", "create")) return { ok: false, error: "You do not have permission to invite users." };
  const parsed = inviteSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const v = parsed.data;

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email: v.email,
    options: { data: { full_name: v.full_name, company_id: session.company!.id, job_title: v.job_title ?? null, phone: v.phone ?? null } },
  });
  if (error || !data?.user) {
    return { ok: false, error: /already/i.test(error?.message ?? "") ? "That email already has an account." : (error?.message ?? "The invitation could not be made.") };
  }

  const supabase = await createClient();
  const { error: roleErr } = await supabase.from("user_roles").insert(v.roles.map((role_id) => ({ user_id: data.user.id, role_id })));
  if (roleErr) return friendly(roleErr);

  const mail = brandedEmail({
    heading: "You are invited to MDV Accounts",
    greeting: `Hello ${v.full_name.split(" ")[0]},`,
    paragraphs: [`${session.profile.full_name} added you to MDV Accounts, where MDV keeps its quotations, invoices, payments and project funds.`, "Use the button to choose your password. Then sign in with this email address."],
    button: { label: "Choose my password", url: authLink(await appUrl(), data.properties.hashed_token, "invite") },
    note: "The link works once. If it has expired, use \"Forgot your password?\" on the sign-in page.",
  });
  const sent = await sendMail({ to: v.email, subject: "Your MDV Accounts invitation", ...mail, noCc: true }); // a sign-in link: never copied to a shared mailbox
  revalidatePath("/settings/users");
  return { ok: true, data: { emailed: sent.ok } };
}

/** Sets a user's roles (adds the new ones, removes the ones taken off). */
export async function setUserRoles(userId: string, roleIds: string[]): Promise<ActionResult> {
  if (!roleIds.length) return { ok: false, error: "Keep at least one role, or switch the account off instead." };
  const supabase = await createClient();
  const { data: current, error } = await supabase.from("user_roles").select("role_id").eq("user_id", userId);
  if (error) return friendly(error);
  const had = new Set(((current ?? []) as { role_id: string }[]).map((r) => r.role_id));
  const want = new Set(roleIds);
  const add = [...want].filter((r) => !had.has(r)).map((role_id) => ({ user_id: userId, role_id }));
  const remove = [...had].filter((r) => !want.has(r));
  if (add.length) {
    const { error: e } = await supabase.from("user_roles").insert(add);
    if (e) return friendly(e);
  }
  if (remove.length) {
    const { error: e } = await supabase.from("user_roles").delete().eq("user_id", userId).in("role_id", remove);
    if (e) return friendly(e);
  }
  revalidatePath("/settings/users");
  return { ok: true, data: null };
}

/** Switches an account on or off (off: the person can no longer sign in; their records stay). */
export async function setUserActive(userId: string, active: boolean): Promise<ActionResult> {
  const session = await requireSession();
  if (userId === session.userId && !active) return { ok: false, error: "You cannot switch your own account off." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ is_active: active }).eq("id", userId).select("id");
  if (error) return friendly(error);
  if (!data?.length) return { ok: false, error: "You do not have permission to change this account." };
  revalidatePath("/settings/users");
  return { ok: true, data: null };
}
