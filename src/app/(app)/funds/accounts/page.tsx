import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { Tiles } from "@/components/patterns/tiles";
import { AccountDialog, TransferDialog } from "@/components/funds/account-dialogs";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type Bal = { account_id: string; name: string; kind: string; currency: string; project_id: string | null; opening: number; money_in: number; money_out: number; balance: number };
type Acc = { id: string; name: string; kind: "bank" | "mobile_money" | "cash"; bank_name: string | null; number: string | null; currency: "TZS" | "USD"; opening_balance: number; opening_date: string; project_id: string | null; active: boolean };

const KIND = { bank: "Bank", mobile_money: "Mobile money", cash: "Cash" };

/** Bank accounts, wallets and cash: balance = opening + money in + transfers in - spent - transfers out. */
export default async function AccountsPage() {
  const session = await requirePermission("funds.accounts", "view");
  const supabase = await createClient();
  const [{ data: balances }, { data: accounts }, { data: transfers }] = await Promise.all([
    supabase.rpc("money_account_balances"),
    supabase.from("money_accounts").select("id, name, kind, bank_name, number, currency, opening_balance, opening_date, project_id, active").is("deleted_at", null).order("name"),
    supabase.from("transfers").select("id, transfer_date, amount, reference, from:money_accounts!transfers_from_account_id_fkey(name, currency), to:money_accounts!transfers_to_account_id_fkey(name)").is("deleted_at", null).order("transfer_date", { ascending: false }).limit(50),
  ]);
  const bal = new Map(((balances ?? []) as Bal[]).map((b) => [b.account_id, b]));
  const list = (accounts ?? []) as Acc[];
  const code = new Map(session.projects.map((p) => [p.id, p.code]));
  const canEdit = session.can("funds.accounts", "edit");
  const totalTzs = list.filter((a) => a.currency === "TZS").reduce((s, a) => s + Number(bal.get(a.id)?.balance ?? 0), 0);
  const totalUsd = list.filter((a) => a.currency === "USD").reduce((s, a) => s + Number(bal.get(a.id)?.balance ?? 0), 0);
  return (
    <>
      <PageHeader
        title="Money accounts"
        description="Where money comes in and goes out. Balances count confirmed payments, approved expenses and transfers since each opening date."
        actions={
          session.can("funds.accounts", "create") ? (
            <>
              <TransferDialog accounts={list.filter((a) => a.active)} />
              <AccountDialog projects={session.projects} />
            </>
          ) : null
        }
      />
      <Tiles
        tiles={[
          { label: "Total in TZS accounts", value: money(totalTzs, "TZS") },
          ...(totalUsd ? [{ label: "Total in USD accounts", value: money(totalUsd, "USD") }] : []),
          { label: "Accounts", value: String(list.filter((a) => a.active).length), sub: "in use" },
        ]}
      />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Project</TableHead>
              <TableHead className="text-right">Opening</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              {canEdit ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((a) => {
              const b = bal.get(a.id);
              return (
                <TableRow key={a.id} className={a.active ? undefined : "opacity-60"}>
                  <TableCell>
                    <span className="font-medium">{a.name}</span>
                    <span className="block text-xs text-muted-foreground">{[a.bank_name, a.number].filter(Boolean).join(" · ")}</span>
                  </TableCell>
                  <TableCell>{KIND[a.kind]}</TableCell>
                  <TableCell>{a.project_id ? code.get(a.project_id) : "Shared"}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(a.opening_balance, a.currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(b?.money_in ?? 0, a.currency)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(b?.money_out ?? 0, a.currency)}</TableCell>
                  <TableCell className={`text-right font-semibold tabular-nums ${Number(b?.balance ?? 0) < 0 ? "text-danger" : ""}`}>{money(b?.balance ?? a.opening_balance, a.currency)}</TableCell>
                  {canEdit ? (
                    <TableCell>
                      <AccountDialog account={{ ...a, bank_name: a.bank_name ?? "", number: a.number ?? "" }} projects={session.projects} />
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
            {list.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  Add MDV&apos;s bank accounts and mobile money wallets.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">Recent transfers</h2>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableBody>
              {((transfers ?? []) as unknown as { id: string; transfer_date: string; amount: number; reference: string | null; from: { name: string; currency: string } | null; to: { name: string } | null }[]).map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(t.transfer_date)}</TableCell>
                  <TableCell>
                    {t.from?.name} → {t.to?.name}
                  </TableCell>
                  <TableCell>{t.reference ?? ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(t.amount, t.from?.currency ?? "TZS")}</TableCell>
                </TableRow>
              ))}
              {!transfers?.length ? (
                <TableRow>
                  <TableCell className="py-6 text-center text-muted-foreground">No transfers yet.</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </section>
    </>
  );
}
