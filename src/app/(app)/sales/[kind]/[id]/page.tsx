import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { DocumentPreview } from "@/components/sales/document-preview";
import { DocumentActions, type Recipient } from "@/components/sales/document-actions";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { loadDocData } from "@/lib/data/documents";
import { displayStatus, docHref, isKind, KINDS, METHODS, money, slugFor, statusMeta } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";

const EVENT: Record<string, string> = {
  created: "Made",
  sent: "Sent",
  resent: "Sent again",
  emailed: "Emailed",
  sms: "SMS sent",
  viewed: "Opened by the customer",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
  issued: "Issued",
  delivered: "Delivered",
  approved: "Approved",
  converted: "Converted",
  voided: "Voided",
  payment: "Payment",
  paid: "Paid in full",
  partly_paid: "Partly paid",
  credited: "Credit note applied",
  credit_used: "Customer credit used",
  allocation_removed: "Payment taken off",
  link_revoked: "Customer link turned off",
};

export default async function DocumentPage({ params }: PageProps<"/sales/[kind]/[id]">) {
  const { kind: slug, id } = await params;
  if (!isKind(slug)) notFound();
  const kind = KINDS[slug];
  const session = await requirePermission(kind.resource, "view");
  const supabase = await createClient();
  const data = await loadDocData(supabase, id, await appUrl());
  if (!data || data.document.type !== kind.type) notFound();
  const raw = data.raw as { customer_id: string; source_document_id: string | null };
  const [{ data: events }, { data: derived }, { data: allocs }, { data: contacts }, { data: cust }, { data: people }] = await Promise.all([
    supabase.from("document_events").select("id, event, detail, actor_id, created_at").eq("document_id", id).order("created_at", { ascending: false }),
    supabase.from("documents").select("id, type, number, status, total, currency").eq("source_document_id", id).is("deleted_at", null),
    supabase.from("allocations").select("id, amount, created_at, payment:payments(id, receipt_number, payment_date, method, status), credit:documents!allocations_credit_note_id_fkey(id, type, number)").or(`invoice_id.eq.${id},credit_note_id.eq.${id}`).is("deleted_at", null),
    supabase.from("customer_contacts").select("name, email, phone, is_billing").eq("customer_id", raw.customer_id).eq("is_billing", true),
    supabase.from("customers").select("name, email, phone").eq("id", raw.customer_id).maybeSingle(),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const today = todayISO();
  const d = data.document;
  const shown = displayStatus(d, today);
  const who = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const c = cust as { name: string; email: string | null; phone: string | null } | null;
  const emails: Recipient[] = [
    ...((contacts ?? []) as { name: string; email: string | null }[]).filter((k) => k.email).map((k) => ({ label: `${k.name} <${k.email}>`, value: k.email! })),
    ...(c?.email ? [{ label: `${c.name} <${c.email}>`, value: c.email }] : []),
  ].filter((r, i, a) => a.findIndex((x) => x.value === r.value) === i);
  const phones: Recipient[] = [
    ...((contacts ?? []) as { name: string; phone: string | null }[]).filter((k) => k.phone).map((k) => ({ label: `${k.name} (${k.phone})`, value: k.phone! })),
    ...(c?.phone ? [{ label: `${c.name} (${c.phone})`, value: c.phone }] : []),
  ].filter((r, i, a) => a.findIndex((x) => x.value === r.value) === i);
  const allocRows = (allocs ?? []) as unknown as { id: string; amount: number; created_at: string; payment: { id: string; receipt_number: string | null; payment_date: string; method: string; status: string } | null; credit: { id: string; type: string; number: string | null } | null }[];
  const meta = statusMeta(shown);

  return (
    <>
      <PageHeader
        title={`${kind.label} ${d.number ?? "(draft)"}`}
        description={`${data.customer.name} · ${money(d.total, d.currency)}${d.type === "invoice" && Number(d.balance) > 0 && d.status !== "draft" ? ` · owes ${money(d.balance, d.currency)}` : ""}`}
        actions={
          <DocumentActions
            doc={{ id, type: d.type, status: d.status, number: d.number, balance: Number(d.balance), currency: d.currency, publicUrl: data.publicUrl ?? null, shown }}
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
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <DocumentPreview data={data} today={today} />
        <aside className="space-y-4">
          <section className="rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Status</h2>
              <StatusChip status={shown} tone={meta.tone} label={meta.label} />
            </div>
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
          {((derived ?? []) as { id: string; type: string; number: string | null; status: string; total: number; currency: string }[]).length ? (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="font-semibold">Made from this</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {((derived ?? []) as { id: string; type: string; number: string | null; status: string; total: number; currency: string }[]).map((x) => (
                  <li key={x.id} className="flex justify-between gap-2">
                    <Link className="text-primary hover:underline" href={docHref(x)}>
                      {KINDS[slugFor(x.type)].label} {x.number ?? "(draft)"}
                    </Link>
                    <span className="text-muted-foreground">{statusMeta(x.status).label}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {allocRows.length ? (
            <section className="rounded-xl border bg-card p-4">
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
          <section className="rounded-xl border bg-card p-4">
            <h2 className="font-semibold">History</h2>
            <ol className="mt-2 space-y-2 text-sm">
              {((events ?? []) as { id: number; event: string; detail: Record<string, unknown>; actor_id: string | null; created_at: string }[]).map((e) => (
                <li key={e.id} className="border-l-2 border-[#d98b1f] pl-3">
                  <p className="font-medium">
                    {EVENT[e.event] ?? e.event}
                    {e.detail?.to ? <span className="font-normal text-muted-foreground"> to {String(e.detail.to)}</span> : null}
                    {e.detail?.amount ? <span className="font-normal text-muted-foreground"> · {money(Number(e.detail.amount), d.currency)}</span> : null}
                    {e.detail?.reason ? <span className="font-normal text-muted-foreground"> · {String(e.detail.reason)}</span> : null}
                    {e.detail?.received_by ? <span className="font-normal text-muted-foreground"> · {String(e.detail.received_by)}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(e.created_at, true)} · {e.actor_id ? who.get(e.actor_id) ?? "Staff" : e.detail?.by === "customer" ? "Customer" : "System"}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
