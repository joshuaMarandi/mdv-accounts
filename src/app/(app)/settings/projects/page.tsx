import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { ProjectDialog, type Person, type ProjectRow } from "./project-dialog";

export default async function ProjectsPage() {
  const session = await requirePermission("settings.projects", "view");
  const supabase = await createClient();
  const [{ data: projects }, { data: members }, { data: people }] = await Promise.all([
    supabase.from("projects").select("id, code, name, description, lead_id, active, is_default, logo_url").is("deleted_at", null).order("is_default", { ascending: false }).order("code"),
    supabase.from("project_members").select("project_id, user_id"),
    supabase.from("profiles").select("id, full_name").eq("is_active", true).order("full_name"),
  ]);
  const byProject = new Map<string, string[]>();
  for (const m of (members ?? []) as { project_id: string; user_id: string }[]) byProject.set(m.project_id, [...(byProject.get(m.project_id) ?? []), m.user_id]);
  const list = ((projects ?? []) as Omit<ProjectRow, "members">[]).map((p) => ({ ...p, members: byProject.get(p.id) ?? [] }));
  const names = new Map(((people ?? []) as Person[]).map((p) => [p.id, p.full_name]));
  const canEdit = session.can("settings.projects", "edit");

  return (
    <>
      <PageHeader title="Projects" description="MDV's business lines. Every document, payment and expense belongs to one; MDV general takes everything not tied to an app." actions={session.can("settings.projects", "create") ? <ProjectDialog people={(people ?? []) as Person[]} /> : null} />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Lead</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead>Status</TableHead>
              {canEdit ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-sm font-semibold">
                  <span className="flex items-center gap-2">
                    {p.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- the project's uploaded logo
                      <img src={p.logo_url} alt="" className="h-6 max-w-12 rounded-sm bg-white object-contain" />
                    ) : null}
                    {p.code}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="font-medium">{p.name}</span>
                  {p.is_default ? <span className="ml-2 text-xs text-muted-foreground">(default for documents not tied to an app)</span> : null}
                  {p.description ? <span className="block text-xs text-muted-foreground">{p.description}</span> : null}
                </TableCell>
                <TableCell>{p.lead_id ? names.get(p.lead_id) ?? "-" : "-"}</TableCell>
                <TableCell className="text-right tabular-nums">{p.members.length}</TableCell>
                <TableCell>{p.active ? <Badge className="bg-success-bg text-success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>}</TableCell>
                {canEdit ? (
                  <TableCell>
                    <ProjectDialog project={p} people={(people ?? []) as Person[]} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
