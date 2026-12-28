import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";

/** The Settings group opens its first page the user may view. */
export default async function SettingsPage() {
  const session = await requireSession();
  const first = ["company", "payment_accounts", "projects", "users", "roles", "messages", "notifications", "apps", "audit"].find((k) => session.can(`settings.${k}`, "view"));
  redirect(first ? `/settings/${first.replace(/_/g, "-")}` : "/no-access?resource=settings");
}
