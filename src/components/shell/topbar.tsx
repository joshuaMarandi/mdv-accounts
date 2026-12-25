import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { TopbarTitle } from "./page-title";
import { ThemeToggle } from "./theme";
import { ProfileMenu } from "./profile-menu";
import { HeaderToolsSlot } from "./header-tools";

/** Menu button and page title on the left; the page's date filter and buttons, theme and account on the right. On a phone the page's tools go to a second row. */
export function Topbar() {
  return (
    <header className="sticky top-0 z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-background/95 px-3 py-2 md:flex-nowrap md:gap-3 md:px-4">
      <SidebarTrigger className="size-10 shrink-0" aria-label="Show or hide the menu" />
      <Separator orientation="vertical" className="hidden h-6 md:block" />
      <div className="flex min-w-0 flex-1 items-center">
        <TopbarTitle />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5 md:order-last md:gap-2">
        <ThemeToggle />
        <ProfileMenu />
      </div>
      <div className="order-last hidden w-full justify-end has-[button,a,input]:flex md:order-none md:w-auto md:shrink-0">
        <HeaderToolsSlot />
      </div>
    </header>
  );
}
