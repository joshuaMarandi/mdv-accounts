import Link from "next/link";
import { cn } from "@/lib/utils";

export type Tile = { label: string; value: string; sub?: string; tone?: "danger" | "warning" | "success"; href?: string };

const TONE = { danger: "text-danger", warning: "text-warning", success: "text-success" };

/** The row of summary cards above a page's table. */
export function Tiles({ tiles, className }: { tiles: Tile[]; className?: string }) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", tiles.length >= 4 ? "lg:grid-cols-4" : tiles.length === 3 ? "lg:grid-cols-3" : "", className)}>
      {tiles.map((t) => {
        const body = (
          <>
            <p className="text-sm text-muted-foreground">{t.label}</p>
            <p className={cn("mt-1 text-2xl font-semibold tracking-tight tabular-nums", t.tone && TONE[t.tone])}>{t.value}</p>
            {t.sub ? <p className="mt-0.5 text-xs text-muted-foreground">{t.sub}</p> : null}
          </>
        );
        return t.href ? (
          <Link key={t.label} href={t.href} className="page-card rounded-xl border bg-card p-4 transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {body}
          </Link>
        ) : (
          <div key={t.label} className="page-card rounded-xl border bg-card p-4">
            {body}
          </div>
        );
      })}
    </div>
  );
}
