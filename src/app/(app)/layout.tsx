import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { PermissionProvider, type SessionLite } from "@/components/permissions/provider";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { Topbar } from "@/components/shell/topbar";
import { PageTitleProvider } from "@/components/shell/page-title";
import { HeaderToolsProvider } from "@/components/shell/header-tools";
import { ActivityToasts } from "@/components/shell/activity-toasts";
import { requireSession } from "@/lib/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  const lite: SessionLite = {
    userId: session.userId,
    email: session.email,
    fullName: session.profile.full_name,
    jobTitle: session.profile.job_title,
    avatarUrl: session.profile.avatar_url,
    companyName: session.company?.name ?? "MDV",
    brand: session.company
      ? { id: session.company.id, name: session.company.legal_name || session.company.name, logoUrl: session.company.logo_url, address: session.company.address, city: session.company.city, country: session.company.country, phone: session.company.phone, email: session.company.email, taxNumber: session.company.tin, website: session.company.website }
      : null,
    roleNames: session.roles.map((r) => r.name),
    isOwner: session.permissions.isOwner,
  };
  return (
    <PermissionProvider session={lite} permissions={session.permissions}>
      <PageTitleProvider>
        <HeaderToolsProvider>
        <SidebarProvider>
          <ActivityToasts />
          <AppSidebar />
          <SidebarInset className="min-w-0">
            <Topbar />
            <main className="flex-1 p-4 md:p-6">
              <div className="mx-auto w-full max-w-[1400px] space-y-6">{children}</div>
            </main>
          </SidebarInset>
        </SidebarProvider>
        </HeaderToolsProvider>
      </PageTitleProvider>
    </PermissionProvider>
  );
}
