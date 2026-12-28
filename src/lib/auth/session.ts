import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, permissionScope, type Grant, type PermissionAction, type PermissionContextValue, type Resource } from "@/lib/permissions";

export type Profile = {
  id: string;
  company_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  avatar_url: string | null;
  is_active: boolean;
};

export type Company = {
  id: string;
  name: string;
  legal_name: string | null;
  tin: string | null;
  vrn: string | null;
  address: string | null;
  /** The P.O. Box number (printed on the company seal). */
  po_box: string | null;
  city: string | null;
  country: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo_url: string | null;
  base_currency: string;
  vat_rate: number;
  /** VAT on new documents: when off the VAT line reads 0. */
  vat_enabled: boolean;
};

export type ProjectLite = { id: string; code: string; name: string };
export type RoleSummary = { id: string; name: string; is_owner: boolean };

export type SessionContext = {
  userId: string;
  email: string | null;
  profile: Profile;
  roles: RoleSummary[];
  company: Company | null;
  projects: ProjectLite[];
  myProjects: string[];
  permissions: PermissionContextValue;
  can: (resource: string, action: PermissionAction) => boolean;
  scope: (resource: string, action: PermissionAction) => ReturnType<typeof permissionScope>;
};

/** The signed-in user with profile, roles, grants, menu and projects: loaded once per request. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;

  const { data } = await supabase.rpc("session_context");
  if (!data) return null;
  const c = data as { profile: Profile; roles: RoleSummary[]; grants: Grant[]; resources: Resource[]; company: Company | null; projects: ProjectLite[]; my_projects: string[] };
  const roles = c.roles ?? [];
  const permissions: PermissionContextValue = { isOwner: roles.some((r) => r.is_owner), grants: c.grants ?? [], resources: c.resources ?? [] };
  return {
    userId: claims.sub as string,
    email: (claims.email as string | undefined) ?? c.profile.email ?? null,
    profile: c.profile,
    roles,
    company: c.company,
    projects: c.projects ?? [],
    myProjects: c.my_projects ?? [],
    permissions,
    can: (resource, action) => can(permissions, resource, action),
    scope: (resource, action) => permissionScope(permissions, resource, action),
  };
});

export async function requireSession(): Promise<SessionContext> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.profile.is_active) redirect("/login?inactive=1");
  if (!session.company) redirect("/login?no_company=1");
  return session;
}

/** The permission, or the No access page. */
export async function requirePermission(resource: string, action: PermissionAction = "view"): Promise<SessionContext> {
  const session = await requireSession();
  if (!session.can(resource, action)) redirect(`/no-access?resource=${encodeURIComponent(resource)}&action=${action}`);
  return session;
}
