import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { AddWatcherDialog, WatchersTable, type Watcher } from "./watchers";

/**
 * Who is emailed when a customer accepts or rejects a quotation, or confirms an invoice was received:
 * always the person who made the document, plus the users and roles chosen here.
 */
export default async function CustomerResponsesPage() {
  const session = await requirePermission("settings.notifications", "view");
  const supabase = await createClient();
  const [{ data: w }, { data: people }, { data: roles }, { data: members }] = await Promise.all([
    supabase.from("response_watchers").select("id, user_id, role_id").order("created_at"),
    supabase.from("profiles").select("id, full_name, email, is_active").order("full_name"),
    supabase.from("roles").select("id, name").order("name"),
    supabase.from("user_roles").select("user_id, role_id"),
  ]);
  const users = ((people ?? []) as { id: string; full_name: string; email: string | null; is_active: boolean }[]).filter((p) => p.is_active);
  const roleList = (roles ?? []) as { id: string; name: string }[];
  const byUser = new Map(users.map((u) => [u.id, u]));
  const rows: Watcher[] = ((w ?? []) as { id: string; user_id: string | null; role_id: string | null }[]).map((x) => {
    if (x.user_id) {
      const u = byUser.get(x.user_id);
      return { id: x.id, kind: "user", name: u?.full_name || u?.email || "A user", detail: u?.email ?? "" };
    }
    const names = ((members ?? []) as { user_id: string; role_id: string }[])
      .filter((m) => m.role_id === x.role_id)
      .map((m) => byUser.get(m.user_id)?.full_name)
      .filter(Boolean) as string[];
    return { id: x.id, kind: "role", name: roleList.find((r) => r.id === x.role_id)?.name ?? "A role", detail: names.length ? names.join(", ") : "No one has this role yet" };
  });
  const canEdit = session.can("settings.notifications", "edit");
  return (
    <>
      <PageHeader
        title="Customer responses"
        description="Who is emailed when a customer accepts or rejects a quotation, or confirms an invoice was received. The person who made the document is always told; the office mailbox is copied."
        actions={canEdit ? <AddWatcherDialog users={users.map((u) => ({ id: u.id, name: u.full_name || u.email || "User", detail: u.email ?? undefined }))} roles={roleList} /> : null}
      />
      <Card>
        <CardHeader>
          <CardTitle>Also told</CardTitle>
          <CardDescription>On top of the person who made the quotation or invoice.</CardDescription>
        </CardHeader>
        <CardContent>
          <WatchersTable rows={rows} canEdit={canEdit} />
        </CardContent>
      </Card>
    </>
  );
}
