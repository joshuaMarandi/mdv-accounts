"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentEditor } from "@/components/sales/document-editor";
import { editorData, type EditorData } from "@/app/(app)/sales/editor-actions";
import { KINDS, slugFor } from "@/lib/sales";

/**
 * Create or change a draft in a side sheet (the form is long). Opens from its trigger, or by itself when
 * the address carries ?new=1 or ?edit=1 (links from other pages and the old /new and /edit addresses).
 */
export function DocumentEditorSheet({ type, id = null, trigger, openParam }: { type: string; id?: string | null; trigger?: React.ReactNode; openParam?: "new" | "edit" }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const kind = KINDS[slugFor(type)];
  const fromUrl = openParam ? search.get(openParam) === "1" : false;
  const [open, setOpen] = React.useState(fromUrl);
  const [data, setData] = React.useState<EditorData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const customerId = search.get("customer");

  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    editorData(type, id, customerId).then((res) => {
      if (!alive) return;
      if (res.ok) setData(res.data);
      else {
        setError(res.error);
        toast.error(res.error);
      }
    });
    return () => {
      alive = false;
    };
  }, [open, type, id, customerId]);

  const close = () => {
    setOpen(false);
    setData(null);
    setError(null);
    if (fromUrl) router.replace(pathname, { scroll: false });
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent side="right" className="w-full overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-5xl">
        <SheetHeader className="border-b">
          <SheetTitle>{id ? `Change draft ${kind.label.toLowerCase()}` : `New ${kind.label.toLowerCase()}`}</SheetTitle>
          <SheetDescription>{id ? "Only drafts can be changed; once sent it is fixed." : "Saved as a draft first; it is numbered when you send it."}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {data ? (
            <DocumentEditor
              id={id}
              type={type}
              initial={data.initial}
              initialLines={data.initialLines}
              customers={data.customers}
              products={data.products}
              projects={data.projects}
              vatRate={data.vatRate}
              onCancel={close}
              onSaved={(savedId) => {
                setOpen(false);
                setData(null);
                router.push(`/sales/${slugFor(type)}/${savedId}`);
                router.refresh();
              }}
            />
          ) : error ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{error}</p>
          ) : (
            <div className="space-y-4 py-2" aria-busy>
              <Skeleton className="h-40 w-full rounded-xl" />
              <Skeleton className="h-56 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
