import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate, humanize } from "@/lib/utils";

type AuditRow = { id: number; actor_id: string | null; action: string; table_name: string; row_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string };

const PAGE = 50;
const SKIP = new Set(["updated_at", "updated_by", "created_at", "created_by"]);

/** What changed: the fields whose value differs, before to after. */
function changes(r: AuditRow): string {
  if (r.action === "insert") return "Added";
  if (r.action === "delete") return "Marked deleted";
  if (!r.before || !r.after) return humanize(r.action);
  const keys = Object.keys(r.after).filter((k) => !SKIP.has(k) && JSON.stringify(r.before![k]) !== JSON.stringify(r.after![k]));
  if (!keys.length) return "No visible change";
  return keys.map((k) => `${humanize(k)}: ${r.before![k] ?? "-"} → ${r.after![k] ?? "-"}`).join("; ");
}

/** Every create, change, delete and role change, newest first. Nothing here can be edited or removed. */
export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  await requirePermission("settings.audit", "view");
  const sp = await searchParams;
  const page = Math.max(0, Number(typeof sp.page === "string" ? sp.page : 0) || 0);
  const supabase = await createClient();
  const [{ data, count }, { data: people }] = await Promise.all([
    supabase.from("audit_log").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const rows = (data ?? []) as AuditRow[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));

  return (
    <>
      <PageHeader title="Audit log" description="Every create, change, delete and role change, with who did it and when. It cannot be edited or removed." />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Record</TableHead>
              <TableHead>Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  Nothing recorded yet.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(r.created_at, true)}</TableCell>
                  <TableCell>{r.actor_id ? who.get(r.actor_id) ?? "Former user" : "System"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{humanize(r.action)}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{humanize(r.table_name)}</TableCell>
                  <TableCell className="max-w-xl text-sm">{changes(r)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
          Page {page + 1} of {pages}
        </span>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm" disabled={page === 0}>
            <Link href={`/settings/audit?page=${Math.max(0, page - 1)}`} aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-50" : undefined}>
              Newer
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/settings/audit?page=${page + 1}`} aria-disabled={page + 1 >= pages} className={page + 1 >= pages ? "pointer-events-none opacity-50" : undefined}>
              Older
            </Link>
          </Button>
        </div>
      </div>
    </>
  );
}
