import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { buildResourceTree, type GrantScope, type PermissionAction, type ResourceNode } from "@/lib/permissions";
import { RoleGrid, type GridResource } from "./role-grid";

type RoleRow = { id: string; name: string; description: string | null; is_owner: boolean };
type GrantRow = { role_id: string; resource_key: string; actions: PermissionAction[]; scope: GrantScope };

export default async function RolesPage() {
  const session = await requirePermission("settings.roles", "view");
  const supabase = await createClient();
  const [{ data: roles }, { data: grants }] = await Promise.all([
    supabase.from("roles").select("id, name, description, is_owner").order("is_owner", { ascending: false }).order("name"),
    supabase.from("role_grants").select("role_id, resource_key, actions, scope"),
  ]);
  // Menu order, groups first then their pages.
  const flat: GridResource[] = [];
  const walk = (nodes: ResourceNode[], depth: number) => nodes.forEach((n) => (flat.push({ key: n.key, name: n.name, depth }), walk(n.children, depth + 1)));
  walk(buildResourceTree(session.permissions.resources), 0);
  const list = (roles ?? []) as RoleRow[];
  const canEdit = session.can("settings.roles", "edit");

  return (
    <>
      <PageHeader title="Roles and permissions" description="What each role may see and do, page by page, and whose records: all, their projects, or their own." />
      <Tabs defaultValue={list.find((r) => !r.is_owner)?.id ?? list[0]?.id} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          {list.map((r) => (
            <TabsTrigger key={r.id} value={r.id}>
              {r.name}
            </TabsTrigger>
          ))}
        </TabsList>
        {list.map((r) => {
          const initial: Record<string, { actions: PermissionAction[]; scope: GrantScope }> = {};
          for (const g of ((grants ?? []) as GrantRow[]).filter((g) => g.role_id === r.id)) initial[g.resource_key] = { actions: g.actions, scope: g.scope };
          return (
            <TabsContent key={r.id} value={r.id} className="space-y-3">
              {r.description ? <p className="text-sm text-muted-foreground">{r.description}</p> : null}
              {r.is_owner ? (
                <p className="rounded-xl border bg-card p-6 text-sm">The {r.name} may do everything, on every page and every project. This cannot be changed.</p>
              ) : (
                <RoleGrid roleId={r.id} resources={flat} initial={initial} canEdit={canEdit} />
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}
