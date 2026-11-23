import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { TopbarTitle } from "./page-title";
import { ThemeToggle } from "./theme";
import { ProfileMenu } from "./profile-menu";
import { HeaderToolsSlot } from "./header-tools";

/** Menu button and page title on the left; the page date filter, theme and account on the right. */
export function Topbar() {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 md:gap-3 md:px-4">
      <SidebarTrigger className="size-10 shrink-0" aria-label="Show or hide the menu" />
      <Separator orientation="vertical" className="hidden h-6 md:block" />
      <div className="flex min-w-0 flex-1 items-center">
        <TopbarTitle />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2">
        <HeaderToolsSlot />
        <ThemeToggle />
        <ProfileMenu />
      </div>
    </header>
  );
}
