import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { Tiles } from "@/components/patterns/tiles";
import { NewRequestDialog, RequestButtons } from "@/components/funds/request-widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money, statusMeta } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type Req = { id: string; purpose: string; amount: number; needed_by: string | null; status: string; rejection_reason: string | null; created_at: string; created_by: string; fm_approved_by: string | null; approved_by: string | null; project: { code: string } | null; category: { name: string } | null };

/** Requests for money: finance manager, then director; paying records the expense. */
export default async function FundRequestsPage() {
  const session = await requirePermission("funds.requests", "view");
  const supabase = await createClient();
  const [{ data }, { data: cats }, { data: accounts }, { data: people }] = await Promise.all([
    supabase.from("fund_requests").select("id, purpose, amount, needed_by, status, rejection_reason, created_at, created_by, fm_approved_by, approved_by, project:projects(code), category:expense_categories(name)").is("deleted_at", null).order("created_at", { ascending: false }).limit(1000),
    supabase.from("expense_categories").select("id, name").is("deleted_at", null).order("name"),
    supabase.from("money_accounts").select("id, name").is("deleted_at", null).eq("active", true).order("name"),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const rows = (data ?? []) as unknown as Req[];
  const waiting = rows.filter((r) => r.status === "submitted" || r.status === "approved_fm");
  return (
    <>
      <PageHeader title="Fund requests" description="Money asked for by projects. The finance manager approves, then the director; paying it records the expense." actions={session.can("funds.requests", "create") ? <NewRequestDialog projects={session.projects} categories={(cats ?? []) as { id: string; name: string }[]} /> : null} />
      <Tiles
        tiles={[
          { label: "Waiting for a decision", value: String(waiting.length), sub: money(waiting.reduce((s, r) => s + Number(r.amount), 0)), tone: waiting.length ? "warning" : undefined },
          { label: "Approved, to pay", value: String(rows.filter((r) => r.status === "approved").length) },
          { label: "Paid", value: money(rows.filter((r) => r.status === "paid").reduce((s, r) => s + Number(r.amount), 0)) },
        ]}
      />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Asked on</TableHead>
              <TableHead>What for</TableHead>
              <TableHead>Project</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Needed by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const m = statusMeta(r.status);
              return (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(r.created_at)}</TableCell>
                  <TableCell>
                    <span className="font-medium">{r.purpose}</span>
                    <span className="block text-xs text-muted-foreground">
                      by {who.get(r.created_by) ?? "Staff"}
                      {r.category ? ` · ${r.category.name}` : ""}
                      {r.fm_approved_by ? ` · finance manager: ${who.get(r.fm_approved_by) ?? ""}` : ""}
                      {r.approved_by ? ` · director: ${who.get(r.approved_by) ?? ""}` : ""}
                      {r.rejection_reason ? ` · rejected: ${r.rejection_reason}` : ""}
                    </span>
                  </TableCell>
                  <TableCell>{r.project?.code}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.amount)}</TableCell>
                  <TableCell>{r.needed_by ? formatDate(r.needed_by) : "—"}</TableCell>
                  <TableCell>
                    <StatusChip status={r.status} tone={r.status === "paid" ? "success" : r.status === "approved" ? "info" : m.tone} label={r.status === "approved" ? "Approved, to pay" : r.status === "paid" ? "Paid" : m.label} />
                  </TableCell>
                  <TableCell>
                    <RequestButtons id={r.id} status={r.status} canFm={session.can("funds.requests", "approve")} canFinal={session.can("funds.requests.final", "approve")} canPay={session.can("funds.expenses", "create")} accounts={(accounts ?? []) as { id: string; name: string }[]} />
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                  No requests yet.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
