import Link from "next/link";
import { cn } from "@/lib/utils";

export type Tile = { label: string; value: string; sub?: string; tone?: "danger" | "warning" | "success" | "info"; href?: string };

const TONE = { danger: "text-danger", warning: "text-warning", success: "text-success", info: "text-info" };
const BAR = { danger: "bg-danger", warning: "bg-chart-3", success: "bg-success", info: "bg-info" };

/** The row of summary cards above a page's table: a coloured accent bar on top, the label, the value. */
export function Tiles({ tiles, className }: { tiles: Tile[]; className?: string }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2", tiles.length >= 4 ? "xl:grid-cols-4" : tiles.length === 3 ? "lg:grid-cols-3" : "", className)}>
      {tiles.map((t) => {
        const body = (
          <>
            <span aria-hidden className={cn("absolute inset-x-0 top-0 h-1", t.tone ? BAR[t.tone] : "bg-primary")} />
            <p className="text-xs font-medium text-muted-foreground">{t.label}</p>
            <p className={cn("mt-1 text-2xl font-semibold tracking-tight tabular-nums", t.tone && TONE[t.tone])}>{t.value}</p>
            {t.sub ? <p className="mt-0.5 text-xs text-muted-foreground">{t.sub}</p> : null}
          </>
        );
        return t.href ? (
          <Link key={t.label} href={t.href} className="page-card relative overflow-hidden rounded-xl border bg-card p-4 pt-5 transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {body}
          </Link>
        ) : (
          <div key={t.label} className="page-card relative overflow-hidden rounded-xl border bg-card p-4 pt-5">
            {body}
          </div>
        );
      })}
    </div>
  );
}
