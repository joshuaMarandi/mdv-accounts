"use client";

import * as React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { InHeader } from "./header-tools";

type PageTitle = { title: string; description?: string } | null;

const PageTitleContext = React.createContext<{ value: PageTitle; set: (v: PageTitle) => void }>({ value: null, set: () => {} });

export function PageTitleProvider({ children }: { children: React.ReactNode }) {
  const [value, set] = React.useState<PageTitle>(null);
  return <PageTitleContext.Provider value={{ value, set }}>{children}</PageTitleContext.Provider>;
}

/** Placed by a page: sends its title (and explanation) to the top bar. */
export function SetPageTitle({ title, description }: { title: string; description?: string }) {
  const { set } = React.useContext(PageTitleContext);
  React.useEffect(() => {
    set({ title, description });
    return () => set(null);
  }, [title, description, set]);
  return null;
}

/** The page title in the top bar; its explanation shows on hover or focus. */
export function TopbarTitle() {
  const { value } = React.useContext(PageTitleContext);
  if (!value?.title) return null;
  const heading = <h1 className="truncate text-left text-[15px] leading-5 font-semibold tracking-tight">{value.title}</h1>;
  if (!value.description) return heading;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="-mx-1 max-w-full min-w-0 cursor-help rounded px-1 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
          {heading}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-sm text-sm leading-snug">
        {value.description}
      </TooltipContent>
    </Tooltip>
  );
}

/** A page's title and its buttons and pickers, both in the top bar, so the page itself shows only its content. */
export function PageHeader({ title, description, actions, className }: { title: string; description?: string; actions?: React.ReactNode; className?: string }) {
  return (
    <>
      <SetPageTitle title={title} description={description} />
      <h2 className="print-only text-xl font-semibold">{title}</h2>
      {actions ? (
        <InHeader>
          <div className={cn("no-print flex flex-wrap items-center justify-end gap-2", className)}>{actions}</div>
        </InHeader>
      ) : null}
    </>
  );
}
