"use client";

import * as React from "react";
import type { CompanyBrand } from "@/lib/branding";
import { can as canFn, permissionScope, type GrantScope, type PermissionAction, type PermissionContextValue } from "@/lib/permissions";

export type SessionLite = {
  userId: string;
  email: string | null;
  fullName: string;
  jobTitle: string | null;
  avatarUrl: string | null;
  companyName: string;
  /** Letterhead on exports and documents. */
  brand: CompanyBrand | null;
  roleNames: string[];
  isOwner: boolean;
};

type Ctx = {
  session: SessionLite;
  permissions: PermissionContextValue;
  can: (resource: string, action: PermissionAction) => boolean;
  scope: (resource: string, action: PermissionAction) => GrantScope | null;
};

const PermissionContext = React.createContext<Ctx | null>(null);

export function PermissionProvider({ session, permissions, children }: { session: SessionLite; permissions: PermissionContextValue; children: React.ReactNode }) {
  const value = React.useMemo<Ctx>(
    () => ({
      session,
      permissions,
      can: (resource, action) => canFn(permissions, resource, action),
      scope: (resource, action) => permissionScope(permissions, resource, action),
    }),
    [session, permissions],
  );
  return <PermissionContext.Provider value={value}>{children}</PermissionContext.Provider>;
}

export function usePermissions() {
  const ctx = React.useContext(PermissionContext);
  if (!ctx) throw new Error("usePermissions must be used inside PermissionProvider");
  return ctx;
}

export const useCan = () => usePermissions().can;
export const useSession = () => usePermissions().session;

/** Renders its children only when the user holds the permission. */
export function Can({ resource, action = "view", fallback = null, children }: { resource: string; action?: PermissionAction; fallback?: React.ReactNode; children: React.ReactNode }) {
  return <>{useCan()(resource, action) ? children : fallback}</>;
}
