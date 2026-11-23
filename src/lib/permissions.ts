/**
 * Permission engine (client and server). Mirrors public.permission_scope_for in the database: per role
 * the most specific grant wins (the resource itself, else its closest parent), then the widest scope
 * across the user's roles. The director (owner role) may do everything.
 */
export const ACTIONS = ["view", "create", "edit", "delete", "approve", "export"] as const;
export type PermissionAction = (typeof ACTIONS)[number];

export const SCOPES = ["own", "project", "all"] as const;
export type GrantScope = (typeof SCOPES)[number];

export type Grant = { role_id: string; resource_key: string; actions: PermissionAction[]; scope: GrantScope };

export type Resource = {
  key: string;
  parent_key: string | null;
  name: string;
  label_prefix: string | null;
  path: string | null;
  icon: string | null;
  sort_order: number;
};

export type ResourceNode = Resource & { children: ResourceNode[] };

export type PermissionContextValue = { isOwner: boolean; grants: Grant[]; resources: Resource[] };

const SCOPE_RANK: Record<GrantScope, number> = { own: 1, project: 2, all: 3 };

export function widerScope(a: GrantScope | null, b: GrantScope | null): GrantScope | null {
  if (!a) return b;
  if (!b) return a;
  return SCOPE_RANK[a] >= SCOPE_RANK[b] ? a : b;
}

const matches = (grantKey: string, resource: string) => grantKey === resource || resource.startsWith(grantKey + ".");

export function permissionScope(ctx: PermissionContextValue, resource: string, action: PermissionAction): GrantScope | null {
  if (ctx.isOwner) return "all";
  const bestByRole = new Map<string, Grant>();
  for (const g of ctx.grants) {
    if (!matches(g.resource_key, resource)) continue;
    const current = bestByRole.get(g.role_id);
    if (!current || g.resource_key.length > current.resource_key.length) bestByRole.set(g.role_id, g);
  }
  let scope: GrantScope | null = null;
  for (const g of bestByRole.values()) if (g.actions.includes(action)) scope = widerScope(scope, g.scope);
  return scope;
}

export function can(ctx: PermissionContextValue, resource: string, action: PermissionAction): boolean {
  return permissionScope(ctx, resource, action) !== null;
}

export function buildResourceTree(resources: Resource[]): ResourceNode[] {
  const byKey = new Map<string, ResourceNode>();
  for (const r of [...resources].sort((a, b) => a.sort_order - b.sort_order)) byKey.set(r.key, { ...r, children: [] });
  const roots: ResourceNode[] = [];
  for (const node of byKey.values()) {
    if (node.parent_key && byKey.has(node.parent_key)) byKey.get(node.parent_key)!.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Only the parts of the menu the user may view; groups with nothing left go. */
export function filterTree(ctx: PermissionContextValue, nodes: ResourceNode[]): ResourceNode[] {
  const out: ResourceNode[] = [];
  for (const n of nodes) {
    const children = filterTree(ctx, n.children);
    if ((n.path && can(ctx, n.key, "view")) || children.length > 0) out.push({ ...n, children });
  }
  return out;
}

export const ACTION_LABELS: Record<PermissionAction, string> = { view: "View", create: "Add", edit: "Edit", delete: "Delete", approve: "Approve", export: "Export" };
export const SCOPE_LABELS: Record<GrantScope, string> = { all: "All records", project: "Their projects", own: "Their own records" };
