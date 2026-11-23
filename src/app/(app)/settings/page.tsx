import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";

/** The Settings group opens its first page the user may view. */
export default async function SettingsPage() {
  const session = await requireSession();
  const first = ["company", "projects", "users", "roles", "messages", "apps", "audit"].find((k) => session.can(`settings.${k}`, "view"));
  redirect(first ? `/settings/${first}` : "/no-access?resource=settings");
}
