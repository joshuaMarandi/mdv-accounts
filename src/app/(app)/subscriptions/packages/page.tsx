import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { PackageDialog, type PackageRow } from "@/components/subscriptions/widgets";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";

/** What the apps sell by subscription: price a month or a year, units included, extra units, trial. */
export default async function PackagesPage() {
  const session = await requirePermission("subscriptions.packages", "view");
  const supabase = await createClient();
  const [{ data }, { data: subs }] = await Promise.all([
    supabase.from("packages").select("*, project:projects(code)").is("deleted_at", null).order("active", { ascending: false }).order("name"),
    supabase.from("subscriptions").select("package_id").is("deleted_at", null).in("status", ["trial", "active", "past_due", "suspended"]),
  ]);
  const rows = (data ?? []) as (PackageRow & { project: { code: string } | null })[];
  const used = new Map<string, number>();
  for (const s of (subs ?? []) as { package_id: string }[]) used.set(s.package_id, (used.get(s.package_id) ?? 0) + 1);
  const canEdit = session.can("subscriptions.packages", "edit");
  return (
    <>
      <PageHeader
        title="Packages"
        description="Prices before VAT. Apps keep theirs up to date through the API; a package made here works the same."
        actions={session.can("subscriptions.packages", "create") ? <PackageDialog projects={session.projects} /> : null}
      />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Package</TableHead>
              <TableHead>Project</TableHead>
              <TableHead className="text-right">A month</TableHead>
              <TableHead className="text-right">A quarter</TableHead>
              <TableHead className="text-right">A year</TableHead>
              <TableHead>Included</TableHead>
              <TableHead className="text-right">Extra unit</TableHead>
              <TableHead className="text-right">Trial</TableHead>
              <TableHead className="text-right">Subscriptions</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-muted-foreground">{[p.code, p.source_app ? `from ${p.source_app.toUpperCase()}` : null].filter(Boolean).join(" · ")}</div>
                </TableCell>
                <TableCell className="font-mono">{p.project?.code}</TableCell>
                <TableCell className="text-right tabular-nums">{money(p.price_month, p.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(p.price_quarter ?? Number(p.price_month) * 3, p.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(p.price_year ?? Number(p.price_month) * 12, p.currency)}</TableCell>
                <TableCell>{p.units_included ? `${p.units_included} ${p.unit_name}s` : "-"}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(p.extra_unit_price_month) ? `${money(p.extra_unit_price_month, p.currency)} / ${p.unit_name}` : "-"}</TableCell>
                <TableCell className="text-right tabular-nums">{p.trial_days ? `${p.trial_days} days` : "-"}</TableCell>
                <TableCell className="text-right tabular-nums">{used.get(p.id) ?? 0}</TableCell>
                <TableCell>
                  <StatusChip status={p.active ? "active" : "draft"} tone={p.active ? "success" : "neutral"} label={p.active ? "Offered" : "Off"} />
                </TableCell>
                <TableCell>{canEdit ? <PackageDialog pkg={p} projects={session.projects} canDelete={session.can("subscriptions.packages", "delete")} /> : null}</TableCell>
              </TableRow>
            ))}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={11} className="py-10 text-center text-muted-foreground">
                  No packages yet. FMS sends its packages when it is connected; you can also make one here.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
