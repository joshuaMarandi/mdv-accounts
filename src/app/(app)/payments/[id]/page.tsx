import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { StatusChip } from "@/components/patterns/status-chip";
import { PaymentActions } from "@/components/payments/payment-actions";
import { ProofUpload } from "@/components/payments/proof-upload";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { METHODS, money, statusMeta } from "@/lib/sales";
import { formatDate } from "@/lib/utils";

type Pay = {
  id: string; payment_date: string; receipt_number: string | null; method: string; reference: string | null; amount: number; currency: string; fx_rate: number; amount_tzs: number;
  unallocated: number; allocated_total: number; status: string; rejection_reason: string | null; source: string; notes: string | null; confirmed_at: string | null; customer_id: string;
  customer: { name: string; email: string | null } | null; project: { code: string; name: string } | null; account: { name: string } | null;
};

export default async function PaymentPage({ params }: PageProps<"/payments/[id]">) {
  const session = await requirePermission("payments.received", "view");
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("payments").select("*, customer:customers(name, email), project:projects(code, name), account:money_accounts(name)").eq("id", id).maybeSingle();
  if (!data) notFound();
  const p = data as unknown as Pay;
  const [{ data: allocs }, { data: open }, { data: files }, { data: recips }] = await Promise.all([
    supabase.from("allocations").select("id, amount, created_at, invoice:documents!allocations_invoice_id_fkey(id, number, total, balance, status)").eq("payment_id", id).is("deleted_at", null),
    p.status !== "rejected" && Number(p.unallocated) > 0
      ? supabase.from("documents").select("id, number, due_date, balance").eq("customer_id", p.customer_id).eq("type", "invoice").eq("currency", p.currency).in("status", ["sent", "partly_paid"]).is("deleted_at", null).order("due_date")
      : Promise.resolve({ data: [] }),
    supabase.from("attachments").select("id, file_name, mime_type, size_bytes, created_at").eq("table_name", "payments").eq("row_id", id).is("deleted_at", null).order("created_at"),
    supabase.rpc("customer_recipients", { p_customer: p.customer_id, p_kind: "receipt" }),
  ]);
  const proofs = (files ?? []) as { id: string; file_name: string; mime_type: string | null; size_bytes: number | null; created_at: string }[];
  const m = statusMeta(p.status);
  const canEdit = session.can("payments.received", "edit");
  return (
    <>
      <PageHeader
        title={p.receipt_number ? `Payment ${p.receipt_number}` : "Pending payment"}
        description={`${p.customer?.name ?? ""} · ${money(p.amount, p.currency)} · ${formatDate(p.payment_date)}`}
        actions={
          <PaymentActions
            payment={{ id, status: p.status, unallocated: Number(p.unallocated), currency: p.currency, receipt: p.receipt_number }}
            recipients={(recips ?? []) as { email: string; name: string | null }[]}
            customerId={p.customer_id}
            canEdit={canEdit}
            openInvoices={(open ?? []) as { id: string; number: string; due_date: string | null; balance: number }[]}
            allocations={((allocs ?? []) as unknown as { id: string; amount: number; invoice: { id: string; number: string | null } | null }[]).map((a) => ({ id: a.id, amount: a.amount, number: a.invoice?.number ?? "" }))}
          />
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <section className="page-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Payment</h2>
            <StatusChip status={p.status} tone={m.tone} label={m.label} />
          </div>
          <dl className="mt-4 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
            {[
              ["Customer", <Link key="c" className="text-primary hover:underline" href={`/customers/${p.customer_id}`}>{p.customer?.name}</Link>],
              ["Date", formatDate(p.payment_date)],
              ["Amount", money(p.amount, p.currency)],
              ...(p.currency !== "TZS" ? [["In TZS", `${money(p.amount_tzs, "TZS")} at ${Number(p.fx_rate)}`]] : []),
              ["Method", METHODS[p.method] ?? p.method],
              ["Reference", p.reference ?? "-"],
              ["Into account", p.account?.name ?? "Not set"],
              ["Project", p.project ? `${p.project.code} · ${p.project.name}` : "-"],
              ["Recorded from", p.source === "api" ? "An MDV app" : p.source === "customer" ? "The customer" : "Here"],
              ["Receipt", p.receipt_number ?? "Given when confirmed"],
              ...(p.rejection_reason ? [["Rejected because", p.rejection_reason]] : []),
              ...(p.notes ? [["Notes", p.notes]] : []),
            ].map(([k, v]) => (
              <div key={String(k)} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="page-card p-5">
          <h2 className="font-semibold">Where the money went</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {((allocs ?? []) as unknown as { id: string; amount: number; invoice: { id: string; number: string | null; balance: number; status: string } | null }[]).map((a) => (
              <li key={a.id} className="flex justify-between gap-2 rounded-lg border p-3">
                <span>
                  <Link className="font-medium text-primary hover:underline" href={`/sales/invoices/${a.invoice?.id}`}>
                    {a.invoice?.number}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{a.invoice ? `${statusMeta(a.invoice.status, "invoice").label}, owes ${money(a.invoice.balance, p.currency)}` : ""}</span>
                </span>
                <span className="font-medium tabular-nums">{money(a.amount, p.currency)}</span>
              </li>
            ))}
            <li className="flex justify-between gap-2 rounded-lg bg-muted/60 p-3">
              <span>Kept as credit for the next invoice</span>
              <span className="font-medium tabular-nums">{money(p.unallocated, p.currency)}</span>
            </li>
          </ul>
        </section>
        <section className="page-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Proof of payment</h2>
            {session.can("payments.received", "create") ? <ProofUpload paymentId={id} /> : null}
          </div>
          {proofs.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {proofs.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                  <a className="font-medium text-primary hover:underline" href={`/api/attachments/${f.id}`} target="_blank" rel="noopener">
                    {f.file_name}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {f.size_bytes ? `${Math.max(1, Math.round(f.size_bytes / 1024))} KB · ` : ""}
                    {formatDate(f.created_at, true)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No proof attached yet.</p>
          )}
        </section>
      </div>
    </>
  );
}
