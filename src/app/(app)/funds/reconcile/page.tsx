import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { Tiles } from "@/components/patterns/tiles";
import { LineButtons, ReconcileToolbar } from "@/components/funds/reconcile-widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type Line = { id: string; line_date: string; description: string | null; reference: string | null; amount: number; status: string; matched_type: string | null; matched_id: string | null };
const TONE = { unmatched: "neutral", suggested: "warning", matched: "success", ignored: "neutral" } as const;
const LABEL = { unmatched: "Not matched", suggested: "Match suggested", matched: "Matched", ignored: "Ignored" } as const;

/** Statement lines of an account matched to payments, expenses and transfers. */
export default async function ReconcilePage({ searchParams }: PageProps<"/funds/reconcile">) {
  const session = await requirePermission("funds.reconcile", "view");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: accounts } = await supabase.from("money_accounts").select("id, name, currency").is("deleted_at", null).order("name");
  const list = (accounts ?? []) as { id: string; name: string; currency: string }[];
  const account = typeof sp.account === "string" && list.some((a) => a.id === sp.account) ? sp.account : (list[0]?.id ?? null);
  const currency = list.find((a) => a.id === account)?.currency ?? "TZS";
  const { data: lines } = account ? await supabase.from("bank_statement_lines").select("id, line_date, description, reference, amount, status, matched_type, matched_id").eq("account_id", account).is("deleted_at", null).order("line_date", { ascending: false }).limit(1000) : { data: [] };
  const rows = (lines ?? []) as Line[];
  // What each line is matched to, in words.
  const ids = (t: string) => rows.filter((r) => r.matched_type === t && r.matched_id).map((r) => r.matched_id!);
  const [{ data: pays }, { data: exps }] = await Promise.all([
    ids("payment").length ? supabase.from("payments").select("id, receipt_number, customer:customers(name)").in("id", ids("payment")) : Promise.resolve({ data: [] }),
    ids("expense").length ? supabase.from("expenses").select("id, description, supplier").in("id", ids("expense")) : Promise.resolve({ data: [] }),
  ]);
  const label = new Map<string, { text: string; href: string | null }>();
  for (const p of (pays ?? []) as unknown as { id: string; receipt_number: string | null; customer: { name: string } | null }[]) label.set(p.id, { text: `Payment ${p.receipt_number ?? "(pending)"} · ${p.customer?.name ?? ""}`, href: `/payments/${p.id}` });
  for (const e of (exps ?? []) as { id: string; description: string; supplier: string | null }[]) label.set(e.id, { text: `Expense · ${e.description}${e.supplier ? ` (${e.supplier})` : ""}`, href: null });
  const canEdit = session.can("funds.reconcile", "edit");
  return (
    <>
      <PageHeader title="Reconciliation" description="Import the bank or M-Pesa statement; each line is matched to a payment, expense or transfer by amount, date (within 3 days) and reference. Confirm each match." />
      <ReconcileToolbar accounts={list} account={account} canEdit={canEdit} />
      <Tiles
        tiles={[
          { label: "Not matched", value: String(rows.filter((r) => r.status === "unmatched").length), tone: rows.some((r) => r.status === "unmatched") ? "warning" : undefined },
          { label: "Suggested, to confirm", value: String(rows.filter((r) => r.status === "suggested").length) },
          { label: "Matched", value: String(rows.filter((r) => r.status === "matched").length), tone: "success" },
          { label: "Lines", value: String(rows.length) },
        ]}
      />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Details</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Matched to</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const m = r.matched_id ? label.get(r.matched_id) : null;
              const st = r.status as keyof typeof TONE;
              return (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(r.line_date)}</TableCell>
                  <TableCell className="max-w-xs">{r.description}</TableCell>
                  <TableCell>{r.reference}</TableCell>
                  <TableCell className={`text-right tabular-nums ${r.amount < 0 ? "text-danger" : "text-success"}`}>{money(r.amount, currency)}</TableCell>
                  <TableCell className="text-sm">{m ? m.href ? <Link className="text-primary hover:underline" href={m.href}>{m.text}</Link> : m.text : r.matched_type === "transfer" ? "Transfer" : "-"}</TableCell>
                  <TableCell>
                    <StatusChip status={st} tone={TONE[st] ?? "neutral"} label={LABEL[st] ?? r.status} />
                  </TableCell>
                  <TableCell>
                    <LineButtons id={r.id} status={r.status} canEdit={canEdit} />
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  {account ? "No statement lines yet. Import the statement for this account." : "Add a money account first."}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
