"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/patterns/data-table";
import { StatusChip } from "@/components/patterns/status-chip";
import { money, statusMeta } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

/** A column described by data (so server pages can define tables): text, date, money, status, number. */
export type ColSpec = { key: string; header: string; kind?: "text" | "date" | "money" | "status" | "number" | "strong"; currencyKey?: string; align?: "right" };

function value(row: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), row);
}

/**
 * The FMS data table (search, sort, pages, Excel, PDF and CSV export, the top-bar date filter) with
 * columns given as data. Rows open `${hrefBase}/${id}` unless `hrefKey` names another column.
 */
export function RecordTable({ rows, columns, hrefBase, hrefKey, searchKeys, statusKey, statusType, exportName, emptyTitle, emptyDescription, dateFilter = true, canExport = true }: {
  rows: Record<string, unknown>[];
  columns: ColSpec[];
  hrefBase?: string;
  hrefKey?: string;
  searchKeys?: string[];
  statusKey?: string;
  /** Document type whose own status words apply (invoices: Pending, Partially paid, Fully paid). */
  statusType?: string;
  exportName?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  dateFilter?: boolean;
  canExport?: boolean;
}) {
  const defs: ColumnDef<Record<string, unknown>, unknown>[] = columns.map((c) => ({
    id: c.key,
    accessorFn: (row) => {
      const v = value(row, c.key);
      if (c.kind === "money" || c.kind === "number") return v === null || v === undefined ? null : Number(v);
      return v;
    },
    header: c.header,
    meta: c.kind === "date" ? { dateOf: (row: Record<string, unknown>) => value(row, c.key) } : undefined,
    cell: ({ row }) => {
      const v = value(row.original, c.key);
      if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">-</span>;
      switch (c.kind) {
        case "date":
          return <span className="whitespace-nowrap">{formatDate(String(v))}</span>;
        case "money":
          return <span className="block text-right whitespace-nowrap tabular-nums">{money(Number(v), String(value(row.original, c.currencyKey ?? "currency") ?? "TZS"))}</span>;
        case "number":
          return <span className="block text-right tabular-nums">{Number(v).toLocaleString("en-TZ")}</span>;
        case "status": {
          const m = statusMeta(String(v), statusType);
          return <StatusChip status={String(v)} tone={m.tone} label={m.label} />;
        }
        case "strong":
          return <span className="font-medium">{String(v)}</span>;
        default:
          return <span>{String(v)}</span>;
      }
    },
  }));
  return (
    <DataTable
      columns={defs}
      data={rows}
      searchKeys={searchKeys as never}
      statusColumn={statusKey}
      statusLabel={statusKey ? (s) => statusMeta(s, statusType).label : undefined}
      rowHref={hrefBase || hrefKey ? (r) => (hrefKey ? (value(r, hrefKey) as string | undefined) : `${hrefBase}/${r.id}`) : undefined}
      canExport={canExport}
      exportName={exportName}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      dateFilter={dateFilter}
      getRowId={(r) => String(r.id)}
    />
  );
}
