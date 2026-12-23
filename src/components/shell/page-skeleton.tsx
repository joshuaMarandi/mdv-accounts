import { Skeleton } from "@/components/ui/skeleton";

/** What a page shows while it loads: the header, a row of summary cards and a table. */
export function PageSkeleton({ tiles = 4, rows = 8, detail = false }: { tiles?: number; rows?: number; detail?: boolean }) {
  return (
    <div className="space-y-6" aria-busy aria-label="Loading">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-36" />
      </div>
      {tiles ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: tiles }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : null}
      {detail ? (
        <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
          <Skeleton className="h-[640px] rounded-xl" />
          <div className="space-y-4">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        </div>
      ) : (
        <div className="page-card overflow-hidden">
          <div className="flex gap-2 border-b p-3">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-10 w-24" />
            <Skeleton className="ml-auto h-10 w-28" />
          </div>
          <div className="space-y-2 p-3">
            {Array.from({ length: rows }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
