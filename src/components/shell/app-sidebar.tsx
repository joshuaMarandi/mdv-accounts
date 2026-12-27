"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { usePermissions } from "@/components/permissions/provider";
import { buildResourceTree, filterTree, type ResourceNode } from "@/lib/permissions";
import { DynamicIcon } from "./icon";
import { SYSTEM_NAME } from "@/lib/branding";

const basePath = (path: string | null) => (path ? path.split("?")[0]! : "");
const label = (n: ResourceNode) => n.name;

/** The menu: the groups the user may see, built from the permissions. */
export function AppSidebar() {
  const { permissions, session } = usePermissions();
  // The company name from its details in the settings.
  const owner = session.brand?.name ?? session.companyName;
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const tree = React.useMemo(() => filterTree(permissions, buildResourceTree(permissions.resources)), [permissions]);

  const isActive = (path: string | null) => {
    const p = basePath(path);
    if (!p) return false;
    return pathname === p || pathname.startsWith(p + "/");
  };
  const groupActive = (n: ResourceNode) => isActive(n.path) || n.children.some((c) => isActive(c.path));
  const close = () => setOpenMobile(false);
  const activeClass = "data-active:bg-sidebar-active data-active:text-sidebar-accent-foreground";

  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <SidebarHeader>
        <Link href="/dashboard" onClick={close} className="flex items-center gap-2 rounded-md px-1 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG mark */}
          <img src="/brand/mdv-mark.svg" alt="" className="size-8 shrink-0 rounded-md" />
          <span className="min-w-0 group-data-[collapsible=icon]:hidden">
            <span className="block truncate text-sm leading-tight font-semibold">{SYSTEM_NAME}</span>
            <span className="block truncate text-xs opacity-75">{owner}</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1.5">
              {tree.map((node) =>
                node.children.length === 0 ? (
                  <SidebarMenuItem key={node.key}>
                    <SidebarMenuButton asChild isActive={isActive(node.path)} tooltip={label(node)} className={`h-10 ${activeClass}`}>
                      <Link href={node.path ?? "#"} onClick={close}>
                        <DynamicIcon icon={node.icon} />
                        <span>{label(node)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : (
                  <Collapsible key={node.key} asChild defaultOpen={groupActive(node)} className="group/collapsible">
                    <SidebarMenuItem>
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton tooltip={label(node)} className="h-10">
                          <DynamicIcon icon={node.icon} />
                          <span>{label(node)}</span>
                          <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" aria-hidden="true" />
                        </SidebarMenuButton>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <SidebarMenuSub className="gap-1 py-1">
                          {node.children.map((child) => (
                            <SidebarMenuSubItem key={child.key}>
                              <SidebarMenuSubButton asChild isActive={isActive(child.path)} className={`h-9 ${activeClass}`}>
                                <Link href={child.path ?? "#"} onClick={close}>
                                  <span>{child.name}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </SidebarMenuItem>
                  </Collapsible>
                ),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
