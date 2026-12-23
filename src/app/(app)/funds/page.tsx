import { PageHeader } from "@/components/shell/page-title";
import { HeaderDates } from "@/components/shell/header-tools";
import { RecordTable } from "@/components/patterns/record-table";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { rangeFromParams } from "@/lib/date-range";
import { money } from "@/lib/sales";

type Row = { project_id: string; code: string; name: string; received: number; spent: number; net: number; invoiced: number; budget: number; budget_used: number; outstanding: number; transferred_in: number; transferred_out: number };

/** Every project's money: received, spent, net, invoiced, owed, budget left. This month unless other dates are chosen. */
export default async function ProjectFundsPage({ searchParams }: PageProps<"/funds">) {
  await requirePermission("funds.overview", "view");
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const range = rangeFromParams(sp, { defaultMonth: true }) ?? { from: "2000-01-01", to: today, label: "All time" };
  const supabase = await createClient();
  const { data } = await supabase.rpc("project_funds", { p_from: range.from, p_to: range.to });
  const rows = ((data ?? []) as Row[]).map((r) => ({ ...r, id: r.project_id, tzs: "TZS", budget_left: Number(r.budget) - Number(r.budget_used), project: `${r.code} · ${r.name}` }));
  const sum = (k: keyof Row) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  return (
    <>
      <HeaderDates first="month" defaultMonth />
      <PageHeader title="Project funds" description={`Money in and out for each project, ${range.label}, with funds moved between projects on the CEO's approval (net = received - spent + in - out). Budget is the project's budget for the year; owed is what customers owe now. In TZS.`} />
      <Tiles
        tiles={[
          { label: "Received", value: money(sum("received")) },
          { label: "Spent", value: money(sum("spent")) },
          { label: "Net", value: money(sum("net")), tone: sum("net") < 0 ? "danger" : "success" },
          { label: "Customers owe", value: money(sum("outstanding")), tone: sum("outstanding") > 0 ? "warning" : undefined },
        ]}
      />
      <RecordTable
        rows={rows}
        dateFilter={false}
        exportName="project-funds"
        searchKeys={["project"]}
        columns={[
          { key: "project", header: "Project", kind: "strong" },
          { key: "invoiced", header: "Invoiced", kind: "money", currencyKey: "tzs" },
          { key: "received", header: "Received", kind: "money", currencyKey: "tzs" },
          { key: "spent", header: "Spent", kind: "money", currencyKey: "tzs" },
          { key: "transferred_in", header: "From other projects", kind: "money", currencyKey: "tzs" },
          { key: "transferred_out", header: "To other projects", kind: "money", currencyKey: "tzs" },
          { key: "net", header: "Net", kind: "money", currencyKey: "tzs" },
          { key: "outstanding", header: "Owed now", kind: "money", currencyKey: "tzs" },
          { key: "budget", header: "Budget (year)", kind: "money", currencyKey: "tzs" },
          { key: "budget_left", header: "Budget left", kind: "money", currencyKey: "tzs" },
        ]}
      />
    </>
  );
}
