import { PageHeader } from "@/components/shell/page-title";
import { requireSession } from "@/lib/auth/session";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const session = await requireSession();
  const p = session.profile;
  return (
    <>
      <PageHeader title="My profile" description={`${p.email ?? ""} · ${session.roles.map((r) => r.name).join(", ") || "No role yet"}`} />
      <ProfileForm userId={p.id} initial={{ full_name: p.full_name, phone: p.phone ?? "", job_title: p.job_title ?? "" }} />
    </>
  );
}
