import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-title";
import { requireSession } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "./profile-form";
import { SignatureSettings } from "./signature-settings";

export default async function ProfilePage() {
  const session = await requireSession();
  const p = session.profile;
  const { data: sig } = await (await createClient()).from("profiles").select("signature_image").eq("id", p.id).maybeSingle();
  return (
    <>
      <PageHeader title="My profile" description={`${p.email ?? ""} · ${session.roles.map((r) => r.name).join(", ") || "No role yet"}`} />
      <ProfileForm userId={p.id} initial={{ full_name: p.full_name, phone: p.phone ?? "", job_title: p.job_title ?? "" }} />
      <Card>
        <CardHeader>
          <CardTitle>Signature</CardTitle>
          <CardDescription>Placed automatically on quotations, proforma invoices and invoices you send, and on documents you approve, with your name and position.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignatureSettings initial={(sig as { signature_image: string | null } | null)?.signature_image ?? null} />
        </CardContent>
      </Card>
    </>
  );
}
