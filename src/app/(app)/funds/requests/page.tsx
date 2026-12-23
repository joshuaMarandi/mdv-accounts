import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { Tiles } from "@/components/patterns/tiles";
import { PendingStamp } from "@/components/patterns/pending-stamp";
import { NewRequestDialog, RequestButtons, type ProjectBalance } from "@/components/funds/request-widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money, statusMeta } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type Req = {
  id: string; purpose: string; amount: number; needed_by: string | null; status: string; rejection_reason: string | null; created_at: string; created_by: string; fm_approved_by: string | null; approved_by: string | null;
  needs_ceo: boolean; available_at_request: number | null; project: { code: string } | null; source: { code: string } | null; category: { name: string } | null; transfer: { amount: number; transfer_date: string } | null;
};

/** Requests for money: finance manager, then director (or straight to the CEO when the project is short); paying records the expense. */
export default async function FundRequestsPage() {
  const session = await requirePermission("funds.requests", "view");
  const supabase = await createClient();
  const [{ data }, { data: cats }, { data: accounts }, { data: people }, { data: bals }] = await Promise.all([
    supabase
      .from("fund_requests")
      .select("id, purpose, amount, needed_by, status, rejection_reason, created_at, created_by, fm_approved_by, approved_by, needs_ceo, available_at_request, project:projects!fund_requests_project_id_fkey(code), source:projects!fund_requests_source_project_id_fkey(code), category:expense_categories(name), transfer:project_transfers!fund_requests_transfer_id_fkey(amount, transfer_date)")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase.from("expense_categories").select("id, name").is("deleted_at", null).order("name"),
    supabase.from("money_accounts").select("id, name").is("deleted_at", null).eq("active", true).order("name"),
    supabase.from("profiles").select("id, full_name"),
    session.can("funds.requests", "create") || session.can("funds.requests", "approve") ? supabase.rpc("project_balances") : Promise.resolve({ data: [] }),
  ]);
  const balances = (bals ?? []) as ProjectBalance[];
  const canFm = session.can("funds.requests", "approve");
  const canFinal = session.can("funds.requests.final", "approve");
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const rows = (data ?? []) as unknown as Req[];
  const waiting = rows.filter((r) => r.status === "submitted" || r.status === "approved_fm" || r.status === "awaiting_ceo");
  const mine = rows.filter((r) => r.created_by !== session.userId && ((r.status === "submitted" && canFm) || ((r.status === "approved_fm" || r.status === "awaiting_ceo") && canFinal)));
  return (
    <>
      <PageHeader title="Fund requests" description="Money asked for by projects. The finance manager approves, then the director; paying it records the expense." actions={session.can("funds.requests", "create") ? <NewRequestDialog projects={session.projects} categories={(cats ?? []) as { id: string; name: string }[]} balances={balances} /> : null} />
      {mine.length ? (
        <div className="page-card flex flex-wrap items-center gap-5 p-4">
          <PendingStamp pending={{ step: "approve", label: mine.some((r) => r.status === "awaiting_ceo") ? "CEO: funds from another project" : canFinal ? "Director approval" : "Finance manager approval", kind: "approve" }} className="h-24 w-auto -rotate-[4deg]" />
          <p className="text-sm">
            <span className="font-semibold">{mine.length} request{mine.length > 1 ? "s" : ""} waiting for you</span>
            <span className="block text-muted-foreground">{money(mine.reduce((s, r) => s + Number(r.amount), 0))} in all. Approve or reject them below.</span>
          </p>
        </div>
      ) : null}
      <Tiles
        tiles={[
          { label: "Waiting for a decision", value: String(waiting.length), sub: money(waiting.reduce((s, r) => s + Number(r.amount), 0)), tone: waiting.length ? "warning" : undefined },
          { label: "Waiting for the CEO", value: String(rows.filter((r) => r.status === "awaiting_ceo").length), sub: "Funds from another project", tone: rows.some((r) => r.status === "awaiting_ceo") ? "warning" : undefined },
          { label: "Approved, to pay", value: String(rows.filter((r) => r.status === "approved").length) },
          { label: "Paid", value: money(rows.filter((r) => r.status === "paid").reduce((s, r) => s + Number(r.amount), 0)) },
        ]}
      />
      {balances.length ? (
        <div className="page-card overflow-hidden">
          <div className="border-b p-3 text-sm font-semibold">Available by project</div>
          <div className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
            {balances.map((b) => (
              <div key={b.project_id} className="bg-card p-3">
                <p className="text-xs text-muted-foreground">
                  {b.code} · {b.name}
                </p>
                <p className={Number(b.available) < 0 ? "text-lg font-semibold text-danger tabular-nums" : "text-lg font-semibold tabular-nums"}>{money(b.available)}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div className="page-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Asked on</TableHead>
              <TableHead>What for</TableHead>
              <TableHead>Project</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>From another project</TableHead>
              <TableHead>Needed by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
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
                      {r.approved_by ? ` · ${r.needs_ceo ? "CEO" : "director"}: ${who.get(r.approved_by) ?? ""}` : ""}
                      {r.rejection_reason ? ` · rejected: ${r.rejection_reason}` : ""}
                    </span>
                  </TableCell>
                  <TableCell>{r.project?.code}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.amount)}</TableCell>
                  <TableCell className="text-sm">
                    {r.needs_ceo ? (
                      <>
                        <span className="font-medium">{r.source?.code ?? "-"}</span>
                        <span className="block text-xs text-muted-foreground">
                          {r.transfer ? `${money(r.transfer.amount)} moved on ${formatDate(r.transfer.transfer_date)}` : r.status === "rejected" ? "Nothing moved" : `Project held ${money(r.available_at_request ?? 0)}`}
                        </span>
                      </>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                  <TableCell>{r.needed_by ? formatDate(r.needed_by) : "-"}</TableCell>
                  <TableCell>
                    <StatusChip status={r.status} tone={r.status === "paid" ? "success" : r.status === "approved" ? "info" : m.tone} label={r.status === "approved" ? "Approved, to pay" : r.status === "paid" ? "Paid" : m.label} />
                  </TableCell>
                  <TableCell>
                    <RequestButtons id={r.id} status={r.status} canFm={canFm} canFinal={canFinal} canPay={session.can("funds.expenses", "create")} accounts={(accounts ?? []) as { id: string; name: string }[]} />
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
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
