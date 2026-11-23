"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, EyeOff, RotateCcw, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { importStatement, setLineStatus, suggestMatches, type StatementLineInput } from "@/app/(app)/funds/actions";

const norm = (s: unknown) => String(s ?? "").toLowerCase().trim();
const num = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = String(v ?? "").replace(/[,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  const n = Number(s);
  return Number.isNaN(n) ? 0 : n;
};

/** A date from a statement cell: 2026-11-05, 05/11/2026, 05-Nov-2026 or an Excel day number. */
function toIso(v: unknown): string {
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) return `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

/** Reads the statement's columns by their names: date, details, reference, and amount (or money in and out). */
function parseRows(rows: Record<string, unknown>[]): StatementLineInput[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]!);
  const find = (...words: string[]) => keys.find((k) => words.some((w) => norm(k).includes(w)));
  const kDate = find("date", "tarehe");
  const kDesc = find("description", "details", "narration", "particulars", "maelezo");
  const kRef = find("reference", "ref", "receipt", "transaction id", "txn");
  const kAmount = find("amount", "kiasi");
  const kIn = find("credit", "money in", "paid in", "deposit");
  const kOut = find("debit", "money out", "withdrawn", "withdrawal");
  return rows
    .map((r) => {
      const amount = kIn || kOut ? num(kIn ? r[kIn] : 0) - Math.abs(num(kOut ? r[kOut] : 0)) : num(kAmount ? r[kAmount] : 0);
      return { line_date: toIso(kDate ? r[kDate] : ""), description: String(kDesc ? r[kDesc] ?? "" : ""), reference: String(kRef ? r[kRef] ?? "" : ""), amount };
    })
    .filter((l) => l.line_date && l.amount);
}

export function ReconcileToolbar({ accounts, account, canEdit }: { accounts: { id: string; name: string }[]; account: string | null; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const file = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);

  async function onFile(f: File) {
    if (!account) return toast.error("Choose the account first");
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: false });
      const sheet = wb.Sheets[wb.SheetNames[0]!]!;
      const lines = parseRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }));
      if (!lines.length) {
        toast.error("No lines found. The file needs columns for the date and the amount (or money in and out).");
        return;
      }
      const res = await importStatement(account, lines);
      if (!res.ok) return toast.error(res.error);
      toast.success(`${res.data.added} lines added, ${res.data.skipped} already there or unreadable; ${res.data.suggested} matched`);
      router.refresh();
    } catch (e) {
      toast.error(`The file could not be read: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  return (
    <div className="page-card flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <Select value={account ?? ""} onValueChange={(v) => router.push(`${pathname}?account=${v}`)}>
        <SelectTrigger className="h-10 w-64" aria-label="Account">
          <SelectValue placeholder="Choose the account" />
        </SelectTrigger>
        <SelectContent>
          {accounts.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {canEdit && account ? (
        <>
          <input ref={file} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <Button className="h-10" disabled={busy} onClick={() => file.current?.click()}>
            <Upload /> Import statement (CSV or Excel)
          </Button>
          <Button
            variant="outline"
            className="h-10"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await suggestMatches(account);
              setBusy(false);
              if (!res.ok) return toast.error(res.error);
              toast.success(`${res.data} new matches found`);
              router.refresh();
            }}
          >
            <Search /> Find matches
          </Button>
        </>
      ) : null}
    </div>
  );
}

export function LineButtons({ id, status, canEdit }: { id: string; status: string; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  if (!canEdit) return null;
  const set = async (s: "matched" | "ignored" | "unmatched") => {
    setBusy(true);
    const res = await setLineStatus(id, s);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    router.refresh();
  };
  return (
    <div className="flex justify-end gap-1">
      {status === "suggested" ? (
        <Button size="sm" disabled={busy} onClick={() => set("matched")}>
          <Check /> Confirm
        </Button>
      ) : null}
      {status === "unmatched" || status === "suggested" ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => set("ignored")} aria-label="Ignore">
          <EyeOff className="size-4" />
        </Button>
      ) : null}
      {status === "matched" || status === "ignored" || status === "suggested" ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => set("unmatched")} aria-label="Undo">
          <RotateCcw className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}
