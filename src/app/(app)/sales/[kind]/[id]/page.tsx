import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { documentStamp, STAMP_COLOR } from "@/lib/document-text";
import { statusStampSvg } from "@/lib/seal";
import { describeEvent } from "@/lib/document-history";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Info } from "lucide-react";
import { Tiles } from "@/components/patterns/tiles";
import { DocumentPreview } from "@/components/sales/document-preview";
import { DocumentActions, type Recipient } from "@/components/sales/document-actions";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { loadDocData } from "@/lib/data/documents";
import { displayStatus, docHref, isKind, KINDS, METHODS, money, slugFor, statusMeta } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";

export default async function DocumentPage({ params }: PageProps<"/sales/[kind]/[id]">) {
  const { kind: slug, id } = await params;
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  const session = await requirePermission(kind.resource, "view");
  const supabase = await createClient();
  const data = await loadDocData(supabase, id, await appUrl());
  if (!data || data.document.type !== kind.type) notFound();
  const raw = data.raw as { customer_id: string; source_document_id: string | null; revision?: number; response_reason?: string | null; responded_at?: string | null; responded_by?: string | null };
  const [{ data: events }, { data: derived }, { data: allocs }, { data: contacts }, { data: cust }, { data: people }, { data: revisions }, { data: allowed }] = await Promise.all([
    supabase.from("document_events").select("id, event, detail, actor_id, created_at").eq("document_id", id).order("created_at", { ascending: true }).order("id", { ascending: true }), // oldest first: created at the top, the latest at the bottom
    supabase.from("documents").select("id, type, number, status, total, currency").eq("source_document_id", id).is("deleted_at", null),
    supabase.from("allocations").select("id, amount, created_at, payment:payments(id, receipt_number, payment_date, method, status), credit:documents!allocations_credit_note_id_fkey(id, type, number)").or(`invoice_id.eq.${id},credit_note_id.eq.${id}`).is("deleted_at", null),
    supabase.from("customer_contacts").select("name, email, phone, is_billing").eq("customer_id", raw.customer_id).eq("receives_email", true).is("deleted_at", null),
    supabase.from("customers").select("name, email, phone").eq("id", raw.customer_id).maybeSingle(),
    supabase.from("profiles").select("id, full_name"),
    supabase.from("document_revisions").select("id, revision, number, status, sent_at, responded_at, response_reason, total, created_at").eq("document_id", id).order("revision", { ascending: false }),
    // The contacts set to receive this kind of document by email (or a personal customer's own address).
    supabase.rpc("customer_recipients", { p_customer: raw.customer_id, p_kind: kind.type }),
  ]);
  const revRows = (revisions ?? []) as { id: string; revision: number; number: string | null; status: string; sent_at: string | null; responded_at: string | null; response_reason: string | null; total: number; created_at: string }[];
  const derivedRows = (derived ?? []) as { id: string; type: string; number: string | null; status: string; total: number; currency: string }[];
  const rev = Number(raw.revision ?? 1);
  const today = todayISO();
  const d = data.document;
  const shown = displayStatus(d, today);
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const c = cust as { name: string; email: string | null; phone: string | null } | null;
  const emails: Recipient[] = ((allowed ?? []) as { email: string; name: string | null }[]).map((r) => ({ label: r.name ? `${r.name} <${r.email}>` : r.email, value: r.email }));
  const phones: Recipient[] = [
    ...((contacts ?? []) as { name: string; phone: string | null }[]).filter((k) => k.phone).map((k) => ({ label: `${k.name} (${k.phone})`, value: k.phone! })),
    ...(c?.phone ? [{ label: `${c.name} (${c.phone})`, value: c.phone }] : []),
  ].filter((r, i, a) => a.findIndex((x) => x.value === r.value) === i);
  const allocRows = (allocs ?? []) as unknown as { id: string; amount: number; created_at: string; payment: { id: string; receipt_number: string | null; payment_date: string; method: string; status: string } | null; credit: { id: string; type: string; number: string | null } | null }[];
  const meta = statusMeta(shown, d.type);
  // The seal says the real status in its exact words (it used to say Approved for Accepted and Paid).
  const stamp = documentStamp(d, today);
  // The same round stamp as on the document: type, status and the date of that status.
  const seal = stamp ? statusStampSvg({ type: kind.label, word: stamp.word, date: stamp.date, color: STAMP_COLOR[stamp.tone], id: `side-stamp-${d.id}` }) : null;

  return (
    <>
      <PageHeader
        title={`${kind.label} ${d.number ?? "(draft)"}${rev > 1 ? ` Rev ${rev}` : ""}`}
        description={`${data.customer.name} · ${money(d.total, d.currency)}${d.type === "invoice" && Number(d.balance) > 0 && d.status !== "draft" ? ` · owes ${money(d.balance, d.currency)}` : ""}`}
        actions={
          <DocumentActions
            doc={{ id, type: d.type, status: d.status, number: d.number, balance: Number(d.balance), currency: d.currency, publicUrl: data.publicUrl ?? null, shown, revision: rev, hasInvoice: derivedRows.some((x) => x.type === "invoice" && x.status !== "void"), customerId: raw.customer_id }}
            can={{
              edit: session.can(kind.resource, "edit") || session.can(kind.resource, "create"),
              del: session.can(kind.resource, "delete"),
              approve: session.can(kind.resource, "approve"),
              invoice: session.can("sales.invoices", "create"),
              deliveryNote: session.can("sales.delivery_notes", "create"),
              creditNote: session.can("sales.credit_notes", "create"),
              payment: session.can("payments.received", "create"),
              writeOff: session.can("sales.credit_notes", "approve"),
            }}
            emails={emails}
            phones={phones}
          />
        }
      />
      {d.type === "invoice" && d.status !== "draft" && d.status !== "void" ? (
        <Tiles
          tiles={[
            { label: "Total invoiced", value: money(d.total, d.currency) },
            { label: "Total paid", value: money(d.paid_total, d.currency), tone: Number(d.paid_total) > 0 ? "success" : undefined },
            { label: "Paid partially", value: d.status === "partly_paid" ? money(d.paid_total, d.currency) : money(0, d.currency), tone: d.status === "partly_paid" ? "info" : undefined, sub: d.status === "partly_paid" ? "Part of the total is paid" : d.status === "paid" ? "Fully paid" : "No payment yet" },
            { label: "Outstanding balance", value: money(d.balance, d.currency), tone: Number(d.balance) > 0 ? (shown === "overdue" ? "danger" : "warning") : "success", sub: shown === "overdue" ? "Overdue" : d.due_date ? `Due ${formatDate(d.due_date)}` : undefined },
          ]}
        />
      ) : null}
      {d.type === "quotation" && d.status === "declined" && raw.response_reason ? (
        <div role="status" className="status-chip-danger rounded-xl p-4">
          <p className="font-semibold">
            Rejected by {raw.responded_by ?? data.customer.name}
            {raw.responded_at ? ` on ${formatDate(raw.responded_at, true)}` : ""}
          </p>
          <p className="mt-1 text-sm">Reason: {raw.response_reason}</p>
          <p className="mt-1 text-sm">Send it again to send it as Rev {rev + 1} with the same number, or change it first.</p>
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <DocumentPreview data={data} today={today} />
        <aside className="space-y-4">
          <section className="page-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Status</h2>
              <StatusChip status={shown} tone={meta.tone} label={meta.label} />
            </div>
            {seal ? <div className="mx-auto mt-3 size-32" dangerouslySetInnerHTML={{ __html: seal }} /> : null}
            {stamp?.lines.map((line) => (
              <p key={line} className="mt-2 text-center text-sm">
                {line}
              </p>
            ))}
            <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Customer</dt>
              <dd className="text-right">
                <Link className="text-primary hover:underline" href={`/customers/${raw.customer_id}`}>
                  {data.customer.name}
                </Link>
              </dd>
              {d.type === "invoice" ? (
                <>
                  <dt className="text-muted-foreground">Paid</dt>
                  <dd className="text-right tabular-nums">{money(d.paid_total, d.currency)}</dd>
                  <dt className="text-muted-foreground">Balance</dt>
                  <dd className="text-right font-semibold tabular-nums">{money(d.balance, d.currency)}</dd>
                </>
              ) : null}
              {data.source?.number && raw.source_document_id ? (
                <>
                  <dt className="text-muted-foreground">Made from</dt>
                  <dd className="text-right">
                    <Link className="text-primary hover:underline" href={docHref({ id: raw.source_document_id, type: data.source.type })}>
                      {data.source.number}
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          </section>
          {revRows.length ? (
            <section className="page-card p-4">
              <h2 className="font-semibold">Earlier revisions</h2>
              <ol className="mt-2 space-y-3 text-sm">
                {revRows.map((r) => (
                  <li key={r.id} className="border-l-2 border-danger/60 pl-3">
                    <p className="font-medium">
                      {r.number ?? "Draft"} Rev {r.revision} · <span className="tabular-nums">{money(r.total, d.currency)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {statusMeta(r.status === "declined" ? "rejected" : r.status).label}
                      {r.responded_at ? ` ${formatDate(r.responded_at, true)}` : r.sent_at ? `, sent ${formatDate(r.sent_at, true)}` : ""}
                    </p>
                    {r.response_reason ? <p className="mt-0.5 text-xs">Reason: {r.response_reason}</p> : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          {derivedRows.length ? (
            <section className="page-card p-4">
              <h2 className="font-semibold">Made from this</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {derivedRows.map((x) => (
                  <li key={x.id} className="flex justify-between gap-2">
                    <Link className="text-primary hover:underline" href={docHref(x)}>
                      {KINDS[slugFor(x.type)].label} {x.number ?? "(draft)"}
                    </Link>
                    <span className="text-muted-foreground">{statusMeta(x.status, x.type).label}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {allocRows.length ? (
            <section className="page-card p-4">
              <h2 className="font-semibold">{d.type === "credit_note" ? "Applied to" : "Payments and credits"}</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {allocRows.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2">
                    {a.payment ? (
                      <Link className="text-primary hover:underline" href={`/payments/${a.payment.id}`}>
                        {a.payment.receipt_number ?? "Pending payment"} · {METHODS[a.payment.method] ?? a.payment.method}
                        {a.payment.status === "pending" ? " (pending)" : ""}
                      </Link>
                    ) : a.credit ? (
                      <Link className="text-primary hover:underline" href={docHref(a.credit)}>
                        Credit note {a.credit.number}
                      </Link>
                    ) : (
                      <span>Invoice</span>
                    )}
                    <span className="tabular-nums">{money(a.amount, d.currency)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="page-card p-4">
            <h2 className="font-semibold">History</h2>
            <ol className="mt-2 space-y-2 text-sm">
              {((events ?? []) as { id: number; event: string; detail: Record<string, unknown>; actor_id: string | null; created_at: string }[]).map((e) => {
                const line = describeEvent(e, { type: d.type, currency: d.currency, customer: data.customer.name, staff: (uid) => who.get(uid) ?? null, docs: new Map(derivedRows.map((x) => [x.id, x])) });
                return (
                  <li key={e.id} className="border-l-2 border-chart-3 pl-3">
                    <p className="font-medium">
                      {line.text}
                      {line.link ? (
                        <>
                          {" "}
                          <Link className="text-primary hover:underline" href={line.link.href}>
                            {line.link.label}
                          </Link>
                        </>
                      ) : null}
                      {line.tip ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button type="button" className="ml-1 inline-flex size-5 cursor-pointer items-center justify-center rounded-full align-middle text-muted-foreground hover:text-primary" aria-label="What this means">
                              <Info className="size-3.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">{line.tip}</TooltipContent>
                        </Tooltip>
                      ) : null}
                    </p>
                    {line.detail ? <p className="text-sm">{line.detail}</p> : null}
                    <p className="text-xs text-muted-foreground">{formatDate(e.created_at, true)}</p>
                  </li>
                );
              })}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
