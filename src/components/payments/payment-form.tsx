"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect } from "@/components/patterns/search-select";
import { createClient } from "@/lib/supabase/client";
import { recordPayment } from "@/app/(app)/payments/actions";
import { METHODS, money } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";

type Customer = { id: string; name: string; currency: string; email: string | null };
type Account = { id: string; name: string; kind: string; currency: string; number?: string | null; is_default?: boolean };
type OpenInvoice = { id: string; number: string; issue_date: string; due_date: string | null; balance: number; project_id: string };

const NONE = "__none__";

export function PaymentForm({ customers, accounts, projects, presetCustomer, presetInvoice, canConfirm }: { customers: Customer[]; accounts: Account[]; projects: { id: string; code: string; name: string }[]; presetCustomer: string | null; presetInvoice: string | null; canConfirm: boolean }) {
  const router = useRouter();
  const [customerId, setCustomerId] = React.useState(presetCustomer ?? "");
  const customer = customers.find((c) => c.id === customerId);
  const [p, setP] = React.useState({ payment_date: todayISO(), amount: "", currency: customer?.currency ?? "TZS", fx_rate: "1", method: "bank", reference: "", account_id: (accounts.find((a) => a.is_default) ?? (accounts.length === 1 ? accounts[0] : undefined))?.id ?? "", project_id: "", notes: "" });
  const [invoices, setInvoices] = React.useState<OpenInvoice[]>([]);
  const [manual, setManual] = React.useState<Record<string, string>>({});
  const [touched, setTouched] = React.useState(false);
  const [confirm, setConfirm] = React.useState(canConfirm);
  const [receipt, setReceipt] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [proof, setProof] = React.useState<File | null>(null);

  // The customer's open invoices in the payment's currency, oldest due first.
  React.useEffect(() => {
    if (!customerId) return;
    let live = true;
    createClient()
      .from("documents")
      .select("id, number, issue_date, due_date, balance, project_id")
      .eq("customer_id", customerId)
      .eq("type", "invoice")
      .eq("currency", p.currency)
      .in("status", ["sent", "partly_paid"])
      .is("deleted_at", null)
      .order("due_date", { ascending: true })
      .then(({ data }) => {
        if (!live) return;
        const list = (data ?? []) as OpenInvoice[];
        setInvoices(list);
        if (presetInvoice && list.some((i) => i.id === presetInvoice) && !p.amount) {
          const inv = list.find((i) => i.id === presetInvoice)!;
          setP((s) => ({ ...s, amount: String(inv.balance), project_id: inv.project_id }));
        }
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the customer or currency changes
  }, [customerId, p.currency]);

  const shown = React.useMemo(() => (customerId ? invoices : []), [customerId, invoices]);
  // The allocation: oldest first (the invoice opened from goes first), until the person changes it by hand.
  const auto = React.useMemo(() => {
    let left = Number(p.amount) || 0;
    const next: Record<string, string> = {};
    const ordered = presetInvoice ? [...shown.filter((i) => i.id === presetInvoice), ...shown.filter((i) => i.id !== presetInvoice)] : shown;
    for (const inv of ordered) {
      const a = Math.min(left, Number(inv.balance));
      if (a > 0) next[inv.id] = String(Math.round(a * 100) / 100);
      left -= a;
    }
    return next;
  }, [p.amount, shown, presetInvoice]);
  const alloc = touched ? manual : auto;

  const allocated = Object.values(alloc).reduce((s, v) => s + (Number(v) || 0), 0);
  const amount = Number(p.amount) || 0;
  const credit = Math.round((amount - allocated) * 100) / 100;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customerId) return toast.error("Choose the customer.");
    if (!(amount > 0)) return toast.error("Enter the amount.");
    if (!p.account_id) return toast.error("Choose the account the money went into.");
    if (credit < -0.004) return toast.error("More is allocated than was paid.");
    if (!proof) return toast.error("Attach the proof of payment (a PDF or a photo).");
    if (proof.size > 5 * 1024 * 1024) return toast.error("Proof of payment must be under 5 MB.");
    const form = new FormData();
    form.set("proof", proof);
    setBusy(true);
    const allocations = Object.entries(alloc).map(([invoice_id, v]) => ({ invoice_id, amount: Number(v) })).filter((a) => a.amount > 0);
    const res = await recordPayment(
      { customer_id: customerId, project_id: p.project_id || null, payment_date: p.payment_date, amount, currency: p.currency, fx_rate: Number(p.fx_rate) || 1, method: p.method, reference: p.reference, account_id: p.account_id || null, notes: p.notes },
      allocations,
      confirm,
      confirm && receipt,
      form,
    );
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    if (res.data.warning) toast.warning(res.data.warning);
    else toast.success(confirm ? "Payment confirmed. The invoices are updated." : "Payment recorded as pending.");
    router.push(`/payments/${res.data.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-3">
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="customer">Received from</FieldLabel>
          <SearchSelect
            id="customer"
            value={customerId}
            options={customers.map((c) => ({ value: c.id, label: c.name }))}
            placeholder="Choose the customer"
            onChange={(v) => {
              setCustomerId(v);
              setTouched(false);
              const c = customers.find((x) => x.id === v);
              if (c) setP((s) => ({ ...s, currency: c.currency, fx_rate: c.currency === "TZS" ? "1" : s.fx_rate }));
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="date">Date received</FieldLabel>
          <Input id="date" type="date" value={p.payment_date} onChange={(e) => setP({ ...p, payment_date: e.target.value })} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="amount">Amount</FieldLabel>
          <Input id="amount" type="number" min={0} step="0.01" value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="currency">Currency</FieldLabel>
          <Select value={p.currency} onValueChange={(v) => setP({ ...p, currency: v, fx_rate: v === "TZS" ? "1" : p.fx_rate })}>
            <SelectTrigger id="currency" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TZS">TZS</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {p.currency !== "TZS" ? (
          <Field>
            <FieldLabel htmlFor="fx">Rate (TZS for 1 {p.currency}) that day</FieldLabel>
            <Input id="fx" type="number" min={0} step="0.0001" value={p.fx_rate} onChange={(e) => setP({ ...p, fx_rate: e.target.value })} required />
          </Field>
        ) : (
          <div />
        )}
        <Field>
          <FieldLabel htmlFor="method">Method</FieldLabel>
          <Select value={p.method} onValueChange={(v) => setP({ ...p, method: v })}>
            <SelectTrigger id="method" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(METHODS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="reference">Reference</FieldLabel>
          <Input id="reference" value={p.reference} onChange={(e) => setP({ ...p, reference: e.target.value })} placeholder="Bank or M-Pesa transaction id" />
        </Field>
        <Field>
          <FieldLabel htmlFor="account">Into account</FieldLabel>
          <Select value={p.account_id} onValueChange={(v) => setP({ ...p, account_id: v })}>
            <SelectTrigger id="account" className="w-full" aria-required>
              <SelectValue placeholder={accounts.length ? "Choose the account" : "No payment accounts yet"} />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                  {a.number ? ` · ${a.number}` : ""} ({a.currency})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Where the money was received. Set the accounts in Settings, Payment accounts.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="project">Project</FieldLabel>
          <Select value={p.project_id || NONE} onValueChange={(v) => setP({ ...p, project_id: v === NONE ? "" : v })}>
            <SelectTrigger id="project" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>The invoice&apos;s project (else MDV general)</SelectItem>
              {projects.map((x) => (
                <SelectItem key={x.id} value={x.id}>
                  {x.code} · {x.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="notes">Notes</FieldLabel>
          <Textarea id="notes" rows={1} value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} />
        </Field>
        <Field className="md:col-span-3">
          <FieldLabel htmlFor="proof">Proof of payment</FieldLabel>
          <Input id="proof" type="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/heic,image/heif" required aria-required onChange={(e) => setProof(e.target.files?.[0] ?? null)} className="h-10 file:mr-3 file:font-medium" />
          <FieldDescription>{proof ? `${proof.name} (${Math.max(1, Math.round(proof.size / 1024))} KB)` : "The bank slip, M-Pesa message screenshot or deposit receipt. PDF or photo, up to 5 MB."}</FieldDescription>
        </Field>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Pays these invoices</h2>
          {touched ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setTouched(false)}>
              Oldest first again
            </Button>
          ) : null}
        </div>
        {!customerId ? <p className="text-sm text-muted-foreground">Choose the customer to see their open invoices.</p> : shown.length === 0 ? <p className="text-sm text-muted-foreground">No open invoices in {p.currency}. The whole amount is kept as credit (an advance) for the next invoice.</p> : null}
        {shown.map((inv) => (
          <div key={inv.id} className="grid items-center gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto_10rem]">
            <div>
              <p className="font-medium">{inv.number}</p>
              <p className="text-xs text-muted-foreground">
                {formatDate(inv.issue_date)}
                {inv.due_date ? ` · due ${formatDate(inv.due_date)}` : ""}
              </p>
            </div>
            <p className="text-sm text-muted-foreground tabular-nums">owes {money(inv.balance, p.currency)}</p>
            <Input
              type="number"
              min={0}
              max={inv.balance}
              step="0.01"
              value={alloc[inv.id] ?? ""}
              onChange={(e) => {
                setManual({ ...alloc, [inv.id]: e.target.value });
                setTouched(true);
              }}
              aria-label={`Amount for ${inv.number}`}
            />
          </div>
        ))}
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Allocated</dt>
          <dd className="text-right tabular-nums">{money(allocated, p.currency)}</dd>
          <dt className={credit < 0 ? "text-danger" : "text-muted-foreground"}>{credit < 0 ? "Over-allocated" : "Kept as credit"}</dt>
          <dd className={`text-right tabular-nums ${credit < 0 ? "text-danger" : ""}`}>{money(Math.abs(credit), p.currency)}</dd>
        </dl>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <label className="flex items-start gap-3 text-sm">
          <Checkbox className="mt-0.5" checked={confirm} disabled={!canConfirm} onCheckedChange={(c) => setConfirm(c === true)} />
          <span>
            <span className="font-medium">Seen in the bank or wallet: confirm now</span>
            <span className="block text-muted-foreground">A confirmed payment gets its receipt number and reduces the balances. Leave it pending when the money is not seen yet.</span>
          </span>
        </label>
        {confirm ? (
          <label className="flex items-start gap-3 text-sm">
            <Checkbox className="mt-0.5" checked={receipt} onCheckedChange={(c) => setReceipt(c === true)} />
            <span>
              <span className="font-medium">Email the receipt</span>
              <FieldDescription>It goes to the customer&apos;s contacts set to get payment receipts.</FieldDescription>
            </span>
          </label>
        ) : null}
      </section>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-10" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" className="h-10" disabled={busy}>
          {busy ? "Saving..." : confirm ? "Record and confirm" : "Record as pending"}
        </Button>
      </div>
    </form>
  );
}
