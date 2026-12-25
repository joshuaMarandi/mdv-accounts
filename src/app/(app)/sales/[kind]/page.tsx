import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { RecordTable } from "@/components/patterns/record-table";
import { DocumentEditorSheet } from "@/components/sales/document-editor-sheet";
import { Tiles } from "@/components/patterns/tiles";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { displayStatus, isKind, KINDS, money } from "@/lib/sales";
import { todayISO } from "@/lib/utils";
import { rangeFromParams } from "@/lib/date-range";

type Row = { id: string; type: string; number: string | null; status: string; issue_date: string; due_date: string | null; valid_until: string | null; currency: string; fx_rate: number; total: number; balance: number; customer: { name: string } | null; project: { code: string } | null };

export default async function DocumentsPage({ params, searchParams }: PageProps<"/sales/[kind]">) {
  const { kind: slug } = await params;
  // The dates from the top bar filter on the server: only that period is read (and the cards follow it).
  const range = rangeFromParams(await searchParams, { defaultMonth: true });
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  const session = await requirePermission(kind.resource, "view");
  const supabase = await createClient();
  let query = supabase
    .from("documents")
    .select("id, type, number, status, issue_date, due_date, valid_until, currency, fx_rate, total, balance, subject, customer:customers(name), project:projects(code)")
    .eq("type", kind.type)
    .is("deleted_at", null);
  if (range) query = query.gte("issue_date", range.from).lte("issue_date", range.to);
  const { data } = await query
    .order("issue_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(3000);
  const today = todayISO();
  const rows = ((data ?? []) as unknown as Row[]).map((d) => ({ ...d, shown: displayStatus(d, today), number_shown: d.number ?? "Draft" }));
  const tzs = (v: number, r: Row) => Number(v) * Number(r.fx_rate || 1);
  const live = rows.filter((r) => !["draft", "void", "cancelled", "declined"].includes(r.status));

  const tiles =
    kind.type === "invoice"
      ? (() => {
          const invoiced = live.reduce((s, r) => s + tzs(r.total, r), 0);
          const outstanding = live.reduce((s, r) => s + tzs(r.balance, r), 0);
          const partly = live.filter((r) => r.status === "partly_paid");
          const overdue = rows.filter((r) => r.shown === "overdue");
          const drafts = rows.filter((r) => r.status === "draft").length;
          return [
            { label: "Total invoiced", value: money(invoiced), sub: `${live.length} invoices sent${drafts ? ` · ${drafts} in draft` : ""}` },
            { label: "Total paid", value: money(invoiced - outstanding), tone: "success" as const, sub: `${live.filter((r) => r.status === "paid").length} fully paid` },
            { label: "Paid partially", value: money(partly.reduce((s, r) => s + tzs(Number(r.total) - Number(r.balance), r), 0)), sub: `${partly.length} partially paid invoices`, tone: "info" as const },
            { label: "Outstanding balance", value: money(outstanding), tone: outstanding > 0 ? ("warning" as const) : undefined, sub: overdue.length ? `${money(overdue.reduce((s, r) => s + tzs(r.balance, r), 0))} overdue on ${overdue.length}` : "Nothing overdue" },
          ];
        })()
      : kind.type === "quotation"
        ? [
            { label: "Quoted", value: money(live.reduce((s, r) => s + tzs(r.total, r), 0)), sub: `${live.length} quotations` },
            { label: "Waiting for an answer", value: String(rows.filter((r) => r.shown === "sent").length) },
            { label: "Accepted", value: String(rows.filter((r) => r.status === "accepted").length), tone: "success" as const },
            { label: "Expired", value: String(rows.filter((r) => r.shown === "expired").length), tone: "warning" as const },
          ]
        : [
            { label: kind.plural, value: String(rows.length) },
            { label: "Drafts", value: String(rows.filter((r) => r.status === "draft").length) },
            ...(kind.type === "credit_note" ? [{ label: "Credited", value: money(live.reduce((s, r) => s + tzs(r.total, r), 0)) }] : [{ label: "Delivered", value: String(rows.filter((r) => r.status === "delivered").length), tone: "success" as const }]),
          ];

  return (
    <>
      <PageHeader
        title={kind.plural}
        description={`${kind.label}s are numbered ${kind.prefix}-YYYY-0001 when first sent; once sent they cannot be changed.`}
        actions={
          session.can(kind.resource, "create") && kind.type !== "credit_note" ? (
            <DocumentEditorSheet
              type={kind.type}
              openParam="new"
              trigger={
                <Button className="h-10">
                  <Plus /> New {kind.label.toLowerCase()}
                </Button>
              }
            />
          ) : null
        }
      />
      <Tiles tiles={tiles} />
      <RecordTable
        rows={rows}
        hrefBase={`/sales/${slug}`}
        searchKeys={["number_shown", "customer.name", "subject"]}
        statusKey="shown"
        statusType={kind.type}
        exportName={kind.plural.toLowerCase().replace(/ /g, "-")}
        emptyTitle={`No ${kind.plural.toLowerCase()} yet`}
        columns={[
          { key: "issue_date", header: "Date", kind: "date" },
          { key: "number_shown", header: "Number", kind: "strong" },
          { key: "customer.name", header: "Customer" },
          { key: "project.code", header: "Project" },
          ...(kind.type === "invoice" ? [{ key: "due_date", header: "Due", kind: "date" as const }] : kind.type === "quotation" ? [{ key: "valid_until", header: "Valid until", kind: "date" as const }] : []),
          ...(kind.type !== "delivery_note" ? [{ key: "total", header: "Total", kind: "money" as const }] : []),
          ...(kind.type === "invoice" ? [{ key: "balance", header: "Balance", kind: "money" as const }] : []),
          { key: "shown", header: "Status", kind: "status" },
        ]}
      />
    </>
  );
}
