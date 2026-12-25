"use client";

import * as React from "react";
import { CalendarRange, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERIODS, monthRange, periodRange, type PeriodKey } from "@/components/hub/periods";
import { cn, formatDate, todayISO } from "@/lib/utils";
import { t } from "@/i18n";

/**
 * The one date filter used on every table and records page: a single button showing the dates in
 * force; it opens quick periods, an optional list (months or years) and a custom From and To.
 */
export type DateValue =
  | { kind: "all" }
  | { kind: "period"; period: PeriodKey }
  | { kind: "pick"; value: string; label: string }
  | { kind: "range"; from: string; to: string };

export const ANY_DATE: DateValue = { kind: "all" };

/** From and to (inclusive, YYYY-MM-DD) for a value; null for any date. Picks are resolved by the caller. */
export function dateValueRange(v: DateValue, today = todayISO()): { from: string; to: string } | null {
  if (v.kind === "period") return periodRange(v.period, today);
  if (v.kind === "range") return { from: v.from || "0000-01-01", to: v.to || "9999-12-31" };
  return null;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month (YYYY-MM) a range covers exactly, else null. */
export function rangeMonth(from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-01$/.test(from)) return null;
  const m = from.slice(0, 7);
  return monthRange(m).to === to ? m : null;
}

export function monthLabel(month: string) {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** The last 36 months, newest first, as picks (m:YYYY-MM). */
export function monthPicks(today = todayISO()): { value: string; label: string }[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: 36 }, (_, i) => {
    const idx = y * 12 + (m - 1) - i;
    const month = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
    return { value: `m:${month}`, label: monthLabel(month) };
  });
}

export function dateValueLabel(v: DateValue) {
  if (v.kind === "all") return t("filter.any_date");
  if (v.kind === "period") return t(`hub.period.${v.period}`);
  if (v.kind === "pick") return v.label;
  if (v.from && v.to && v.from === v.to) return formatDate(v.from);
  if (v.from && v.to && rangeMonth(v.from, v.to)) return monthLabel(rangeMonth(v.from, v.to)!);
  if (v.from && v.to) return `${formatDate(v.from)} – ${formatDate(v.to)}`;
  return v.from ? t("filter.since", { date: formatDate(v.from) }) : t("filter.until", { date: formatDate(v.to) });
}

export function DateRangeFilter({
  value,
  onChange,
  picks,
  className,
  compact,
  allowAll = true,
  first,
}: {
  /** What the filter offers first: one exact date, or one month (then the other choices). */
  first?: "day" | "month";
  /** In the top bar: just the icon on phones, the dates on wider screens. */
  compact?: boolean;
  /** Offer "Any date" (and the clear button). */
  allowAll?: boolean;
  value: DateValue;
  onChange: (v: DateValue) => void;
  /** Extra choices such as months or years, shown under the quick periods. */
  picks?: { heading: string; options: { value: string; label: string }[] };
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [from, setFrom] = React.useState(value.kind === "range" ? value.from : "");
  const [to, setTo] = React.useState(value.kind === "range" ? value.to : "");
  const [day, setDay] = React.useState("");
  const active = value.kind !== "all";
  const clearable = active && allowAll;

  const choose = (v: DateValue) => {
    onChange(v);
    setOpen(false);
  };
  // Month first: the caller's month list, else the last 36 months (chosen as a From and To range).
  const ownMonths = first === "month" && !picks;
  const monthList = first === "month" ? (picks ?? { heading: t("filter.month"), options: monthPicks() }) : null;
  const shownMonth = value.kind === "pick" ? value.value : value.kind === "range" && rangeMonth(value.from, value.to) ? `m:${rangeMonth(value.from, value.to)}` : "";
  const chooseMonth = (v: string) => {
    if (ownMonths) {
      const r = monthRange(v.slice(2));
      choose({ kind: "range", from: r.from, to: r.to });
    } else choose({ kind: "pick", value: v, label: monthList?.options.find((o) => o.value === v)?.label ?? v });
  };

  return (
    <div className={cn("flex items-center", className)}>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) {
            setFrom(value.kind === "range" ? value.from : "");
            setTo(value.kind === "range" ? value.to : "");
            setDay(value.kind === "range" && value.from && value.from === value.to ? value.from : "");
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={cn("h-10 justify-start gap-2", compact ? "max-w-[220px] px-2.5 md:px-3" : "max-w-[260px]", active && "border-primary bg-primary/5 text-primary hover:bg-primary/10", clearable && "rounded-r-none")}
            aria-label={`${t("filter.date")}: ${dateValueLabel(value)}`}
          >
            <CalendarRange className="size-4 shrink-0" aria-hidden="true" />
            {compact ? null : <span className="text-muted-foreground">{t("filter.date")}:</span>}
            <span className={cn("truncate font-medium", compact && "hidden md:inline")}>{dateValueLabel(value)}</span>
            <ChevronDown className={cn("ml-auto size-4 shrink-0 opacity-60", compact && "hidden md:block")} aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align={compact ? "end" : "start"} collisionPadding={8} className="max-h-[min(80svh,600px)] w-[min(calc(100vw-1rem),340px)] space-y-3 overflow-y-auto overscroll-contain p-3">
          {first === "day" ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("filter.exact_date")}</p>
              {/* Applied with the button: typing a date changes it digit by digit, and each change used to reload the page. */}
              <div className="flex gap-2">
                <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-10 min-w-0 flex-1" aria-label={t("filter.exact_date")} />
                <Button type="button" className="h-10 shrink-0" disabled={!/^\d{4}-\d{2}-\d{2}$/.test(day)} onClick={() => choose({ kind: "range", from: day, to: day })}>
                  {t("filter.apply")}
                </Button>
              </div>
            </div>
          ) : null}
          {monthList && monthList.options.length ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{monthList.heading}</p>
              <Select value={shownMonth} onValueChange={chooseMonth}>
                <SelectTrigger className="h-10 w-full" aria-label={monthList.heading}>
                  <SelectValue placeholder={t("filter.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {monthList.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div>
            <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("filter.quick")}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {allowAll ? (
                <PresetButton on={value.kind === "all"} onClick={() => choose(ANY_DATE)}>
                  {t("filter.any_date")}
                </PresetButton>
              ) : null}
              {PERIODS.map((p) => (
                <PresetButton key={p} on={value.kind === "period" && value.period === p} onClick={() => choose({ kind: "period", period: p })}>
                  {t(`hub.period.${p}`)}
                </PresetButton>
              ))}
            </div>
          </div>
          {picks && picks.options.length && first !== "month" ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{picks.heading}</p>
              <Select value={value.kind === "pick" ? value.value : ""} onValueChange={(v) => choose({ kind: "pick", value: v, label: picks.options.find((o) => o.value === v)?.label ?? v })}>
                <SelectTrigger className="h-10 w-full" aria-label={picks.heading}>
                  <SelectValue placeholder={t("filter.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {picks.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div>
            <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("filter.custom")}</p>
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              <label className="min-w-0 space-y-1 text-xs text-muted-foreground">
                {t("common.from")}
                <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-10 w-full min-w-0" />
              </label>
              <label className="min-w-0 space-y-1 text-xs text-muted-foreground">
                {t("common.to")}
                <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-10 w-full min-w-0" />
              </label>
            </div>
            <Button type="button" className="mt-2 h-10 w-full" disabled={(!from && !to) || (!!from && !!to && from > to)} onClick={() => choose({ kind: "range", from, to })}>
              {t("filter.apply")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {clearable ? (
        <Button type="button" variant="outline" size="icon" className="h-10 w-9 rounded-l-none border-l-0 border-primary text-primary" onClick={() => onChange(ANY_DATE)} aria-label={t("filter.clear_date")}>
          <X className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}

function PresetButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "min-h-9 rounded-md border px-2 py-1 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        on ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary/60 hover:bg-primary/5",
      )}
    >
      {children}
    </button>
  );
}
