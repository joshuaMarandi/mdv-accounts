import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { EditUserDialog, InviteUserDialog, type RoleOption } from "./user-dialogs";

type UserRow = { id: string; full_name: string; email: string | null; job_title: string | null; phone: string | null; is_active: boolean; last_seen_at: string | null };

export default async function UsersPage() {
  const session = await requirePermission("settings.users", "view");
  const supabase = await createClient();
  const [{ data: users }, { data: links }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, job_title, phone, is_active, last_seen_at").order("is_active", { ascending: false }).order("full_name"),
    supabase.from("user_roles").select("user_id, role_id"),
    supabase.from("roles").select("id, name, description, is_owner").order("is_owner", { ascending: false }).order("name"),
  ]);
  const roleList = (roles ?? []) as (RoleOption & { is_owner: boolean })[];
  const roleName = new Map(roleList.map((r) => [r.id, r.name]));
  const byUser = new Map<string, string[]>();
  for (const l of (links ?? []) as { user_id: string; role_id: string }[]) byUser.set(l.user_id, [...(byUser.get(l.user_id) ?? []), l.role_id]);
  const canEdit = session.can("settings.users", "edit");

  return (
    <>
      <PageHeader title="Users" description="Everyone who signs in to MDV Accounts, with their roles." actions={session.can("settings.users", "create") ? <InviteUserDialog roles={roleList} /> : null} />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead>Status</TableHead>
              {canEdit ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {((users ?? []) as UserRow[]).map((u) => {
              const ids = byUser.get(u.id) ?? [];
              return (
                <TableRow key={u.id} className={u.is_active ? undefined : "opacity-60"}>
                  <TableCell>
                    <span className="font-medium">{u.full_name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[u.job_title, u.email].filter(Boolean).join(" · ")}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {ids.length ? ids.map((r) => <Badge key={r} variant="secondary">{roleName.get(r)}</Badge>) : <span className="text-sm text-muted-foreground">No role</span>}
                    </div>
                  </TableCell>
                  <TableCell>{u.phone ?? "—"}</TableCell>
                  <TableCell>{u.last_seen_at ? formatDate(u.last_seen_at, true) : "Not yet"}</TableCell>
                  <TableCell>{u.is_active ? <Badge className="bg-success-bg text-success">On</Badge> : <Badge variant="secondary">Off</Badge>}</TableCell>
                  {canEdit ? (
                    <TableCell>
                      <EditUserDialog user={{ id: u.id, full_name: u.full_name, is_active: u.is_active, roles: ids }} roles={roleList} isSelf={u.id === session.userId} />
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
