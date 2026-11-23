import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { BudgetDialog } from "@/components/funds/budget-dialog";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { cn } from "@/lib/utils";

type Row = { budget_id: string; project_code: string; category: string; budget: number; spent: number; used_pct: number | null };

/** Each project's budget for the year against what is spent; amber at 80%, red at 100%. */
export default async function BudgetsPage({ searchParams }: PageProps<"/funds/budgets">) {
  const session = await requirePermission("funds.budgets", "view");
  const sp = await searchParams;
  const thisYear = new Date().getFullYear();
  const year = typeof sp.year === "string" && /^\d{4}$/.test(sp.year) ? Number(sp.year) : thisYear;
  const supabase = await createClient();
  const [{ data }, { data: cats }] = await Promise.all([supabase.rpc("budget_report", { p_year: year }), supabase.from("expense_categories").select("id, name").is("deleted_at", null).order("name")]);
  const rows = ((data ?? []) as Row[]).sort((a, b) => a.project_code.localeCompare(b.project_code) || (a.category === "Whole project" ? -1 : 1));
  return (
    <>
      <PageHeader
        title={`Budgets ${year}`}
        description="Budget against approved expenses, by project and category."
        actions={
          <>
            <div className="flex gap-1 rounded-lg border bg-card p-0.5">
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                <Link key={y} href={`/funds/budgets?year=${y}`} className={cn("rounded-md px-3 py-1.5 text-sm", y === year ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                  {y}
                </Link>
              ))}
            </div>
            {session.can("funds.budgets", "create") ? <BudgetDialog year={year} projects={session.projects} categories={(cats ?? []) as { id: string; name: string }[]} /> : null}
          </>
        }
      />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Project</TableHead>
              <TableHead>Budget for</TableHead>
              <TableHead className="text-right">Budget</TableHead>
              <TableHead className="text-right">Spent</TableHead>
              <TableHead className="text-right">Left</TableHead>
              <TableHead className="w-56">Used</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const pct = Number(r.used_pct ?? 0);
              const tone = pct >= 100 ? "bg-[#b3261e]" : pct >= 80 ? "bg-[#d98b1f]" : "bg-[#0f5c4d]";
              return (
                <TableRow key={r.budget_id}>
                  <TableCell className="font-mono font-semibold">{r.project_code}</TableCell>
                  <TableCell>{r.category}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.budget)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.spent)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.budget - r.spent < 0 && "text-danger")}>{money(r.budget - r.spent)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${pct}% used`}>
                        <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                      <span className={cn("w-14 text-right text-sm tabular-nums", pct >= 100 ? "text-danger" : pct >= 80 ? "text-warning" : "")}>{pct}%</span>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  No budgets for {year} yet.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
