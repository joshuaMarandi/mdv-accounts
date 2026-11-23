"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect } from "@/components/patterns/search-select";
import { saveDocument, type DocInput, type LineInput } from "@/app/(app)/sales/actions";
import { KINDS, money, slugFor, UNITS } from "@/lib/sales";

export type EditorCustomer = { id: string; name: string; currency: string; terms_days: number; tin: string | null };
export type EditorProduct = { id: string; code: string | null; name: string; description: string | null; unit: string; unit_price: number; currency: string; vat_rate: number };
type Line = LineInput & { key: string };

const n = (v: unknown) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
let seq = 0;
const newKey = () => `l${++seq}`;

/** The same sums as the database (document_lines generated columns), for the live totals. */
function lineSums(l: LineInput, includeVat: boolean) {
  const gross = n(l.quantity) * n(l.unit_price) * (1 - n(l.discount_pct) / 100);
  const rate = n(l.vat_rate) / 100;
  if (includeVat) return { net: r2(gross / (1 + rate)), vat: r2(gross - gross / (1 + rate)), total: r2(gross) };
  return { net: r2(gross), vat: r2(gross * rate), total: r2(gross * (1 + rate)) };
}

export function DocumentEditor({
  id,
  type,
  initial,
  initialLines,
  customers,
  products,
  projects,
  defaultVat,
}: {
  id: string | null;
  type: string;
  initial: DocInput;
  initialLines: LineInput[];
  customers: EditorCustomer[];
  products: EditorProduct[];
  projects: { id: string; code: string; name: string }[];
  defaultVat: number;
}) {
  const router = useRouter();
  const kind = KINDS[slugFor(type)];
  const isDN = type === "delivery_note";
  const [doc, setDoc] = React.useState<DocInput>(initial);
  const [lines, setLines] = React.useState<Line[]>(() => (initialLines.length ? initialLines : [{ description: "", quantity: 1, unit: "item", unit_price: "", discount_pct: 0, vat_rate: defaultVat }]).map((l) => ({ ...l, key: newKey() })));
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof DocInput>(k: K, v: DocInput[K]) => setDoc((d) => ({ ...d, [k]: v }));
  const setLine = (key: string, patch: Partial<LineInput>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const customer = customers.find((c) => c.id === doc.customer_id);

  const totals = lines.reduce(
    (t, l) => {
      const s = lineSums(l, !!doc.prices_include_vat);
      const gross = n(l.quantity) * n(l.unit_price);
      const base = doc.prices_include_vat ? gross / (1 + n(l.vat_rate) / 100) : gross;
      return { sub: t.sub + r2(base), net: t.net + s.net, vat: t.vat + s.vat, total: t.total + s.total };
    },
    { sub: 0, net: 0, vat: 0, total: 0 },
  );
  const cur = doc.currency ?? "TZS";

  function pickProduct(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return setLine(key, { product_id: null });
    setLine(key, { product_id: p.id, description: p.description || p.name, unit: p.unit, unit_price: p.unit_price, vat_rate: p.vat_rate });
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!doc.customer_id) return toast.error("Choose the customer");
    const clean = lines.filter((l) => String(l.description).trim()).map(({ key: _key, ...l }) => l);
    if (!clean.length) return toast.error("Add at least one line");
    setBusy(true);
    const res = await saveDocument(id, doc, clean);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(id ? "Draft saved" : `${kind.label} saved as a draft`);
    router.push(`/sales/${slugFor(type)}/${res.data.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={onSave} className="space-y-6">
      <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-3">
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="customer">Customer</FieldLabel>
          <SearchSelect
            id="customer"
            value={doc.customer_id}
            options={customers.map((c) => ({ value: c.id, label: c.name, keywords: [c.tin ?? ""] }))}
            placeholder="Choose the customer"
            onChange={(v) => {
              const c = customers.find((x) => x.id === v);
              setDoc((d) => ({ ...d, customer_id: v ?? "", currency: c?.currency ?? d.currency }));
            }}
          />
          <FieldDescription>
            Not in the list?{" "}
            <Link href="/customers/new" className="text-primary underline-offset-4 hover:underline">
              Add a customer
            </Link>{" "}
            first.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="project">Project</FieldLabel>
          <Select value={doc.project_id ?? ""} onValueChange={(v) => set("project_id", v)}>
            <SelectTrigger id="project" className="w-full">
              <SelectValue placeholder="MDV general" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="issue_date">Date</FieldLabel>
          <Input id="issue_date" type="date" value={doc.issue_date ?? ""} onChange={(e) => set("issue_date", e.target.value)} />
        </Field>
        {type === "invoice" ? (
          <Field>
            <FieldLabel htmlFor="due_date">Due date</FieldLabel>
            <Input id="due_date" type="date" value={doc.due_date ?? ""} onChange={(e) => set("due_date", e.target.value)} />
            <FieldDescription>Empty: {customer ? `${customer.terms_days} days` : "the customer's terms"} after the date.</FieldDescription>
          </Field>
        ) : type === "quotation" ? (
          <Field>
            <FieldLabel htmlFor="valid_until">Valid until</FieldLabel>
            <Input id="valid_until" type="date" value={doc.valid_until ?? ""} onChange={(e) => set("valid_until", e.target.value)} />
            <FieldDescription>Empty: 30 days after the date.</FieldDescription>
          </Field>
        ) : type === "credit_note" ? (
          <Field>
            <FieldLabel htmlFor="credit_reason">Reason</FieldLabel>
            <Select value={doc.credit_reason ?? "other"} onValueChange={(v) => set("credit_reason", v)}>
              <SelectTrigger id="credit_reason" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="return">Goods returned</SelectItem>
                <SelectItem value="discount">Discount given after the invoice</SelectItem>
                <SelectItem value="error">Error on the invoice</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <div />
        )}
        <Field>
          <FieldLabel htmlFor="reference">Customer&apos;s reference (PO)</FieldLabel>
          <Input id="reference" value={doc.reference ?? ""} onChange={(e) => set("reference", e.target.value)} />
        </Field>
        {!isDN ? (
          <>
            <Field>
              <FieldLabel htmlFor="currency">Currency</FieldLabel>
              <Select value={cur} onValueChange={(v) => setDoc((d) => ({ ...d, currency: v, fx_rate: v === "TZS" ? 1 : d.fx_rate }))}>
                <SelectTrigger id="currency" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TZS">TZS</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {cur !== "TZS" ? (
              <Field>
                <FieldLabel htmlFor="fx_rate">Rate (TZS for 1 {cur})</FieldLabel>
                <Input id="fx_rate" type="number" min={0} step="0.0001" value={String(doc.fx_rate ?? "")} onChange={(e) => set("fx_rate", e.target.value)} required />
              </Field>
            ) : (
              <div />
            )}
            <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <span>
                <span className="font-medium">Prices include VAT</span>
                <span className="block text-xs text-muted-foreground">The VAT is worked out from inside the price.</span>
              </span>
              <Switch checked={!!doc.prices_include_vat} onCheckedChange={(c) => set("prices_include_vat", c)} />
            </label>
          </>
        ) : null}
        <Field className="md:col-span-3">
          <FieldLabel htmlFor="subject">Subject</FieldLabel>
          <Input id="subject" value={doc.subject ?? ""} onChange={(e) => set("subject", e.target.value)} placeholder="For example: FMS subscription, January to December 2027" />
        </Field>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Lines</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [{ key: newKey(), description: "", quantity: 1, unit: "item", unit_price: "", discount_pct: 0, vat_rate: defaultVat }, ...ls])}>
            <Plus /> Add line
          </Button>
        </div>
        <div className="space-y-3">
          {lines.map((l) => {
            const s = lineSums(l, !!doc.prices_include_vat);
            return (
              <div key={l.key} className="grid gap-2 rounded-lg border p-3 lg:grid-cols-[1.4fr_2fr_0.7fr_0.8fr_1fr_0.6fr_0.6fr_1fr_auto] lg:items-end">
                <Field>
                  <FieldLabel className="text-xs">Product</FieldLabel>
                  <SearchSelect value={l.product_id ?? ""} options={products.map((p) => ({ value: p.id, label: p.name, keywords: [p.code ?? ""], hint: money(p.unit_price, p.currency) }))} placeholder="Free text" onChange={(v) => pickProduct(l.key, v ?? "")} />
                </Field>
                <Field>
                  <FieldLabel className="text-xs">Description</FieldLabel>
                  <Input value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} required />
                </Field>
                <Field>
                  <FieldLabel className="text-xs">Qty</FieldLabel>
                  <Input type="number" min={0} step="0.001" value={String(l.quantity)} onChange={(e) => setLine(l.key, { quantity: e.target.value })} required />
                </Field>
                <Field>
                  <FieldLabel className="text-xs">Unit</FieldLabel>
                  <Select value={l.unit} onValueChange={(v) => setLine(l.key, { unit: v })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[...new Set([l.unit, ...UNITS])].map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {!isDN ? (
                  <>
                    <Field>
                      <FieldLabel className="text-xs">Unit price</FieldLabel>
                      <Input type="number" min={0} step="0.01" value={String(l.unit_price)} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel className="text-xs">Disc. %</FieldLabel>
                      <Input type="number" min={0} max={100} step="0.01" value={String(l.discount_pct)} onChange={(e) => setLine(l.key, { discount_pct: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel className="text-xs">VAT %</FieldLabel>
                      <Input type="number" min={0} max={100} step="0.01" value={String(l.vat_rate)} onChange={(e) => setLine(l.key, { vat_rate: e.target.value })} />
                    </Field>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Amount</p>
                      <p className="h-9 pt-2 font-medium tabular-nums">{money(doc.prices_include_vat ? s.total : s.net, cur)}</p>
                    </div>
                  </>
                ) : (
                  <div className="lg:col-span-4" />
                )}
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>
        {!isDN ? (
          <dl className="ml-auto grid w-full max-w-sm grid-cols-2 gap-y-1 rounded-lg bg-muted/60 p-4 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right tabular-nums">{money(totals.sub, cur)}</dd>
            {totals.sub - totals.net > 0.004 ? (
              <>
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="text-right tabular-nums">- {money(totals.sub - totals.net, cur)}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">VAT</dt>
            <dd className="text-right tabular-nums">{money(totals.vat, cur)}</dd>
            <dt className="font-semibold text-primary">Total</dt>
            <dd className="text-right font-semibold text-primary tabular-nums">{money(totals.total, cur)}</dd>
          </dl>
        ) : null}
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="notes">Notes (printed)</FieldLabel>
          <Textarea id="notes" rows={3} value={doc.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="terms">Terms (printed)</FieldLabel>
          <Textarea id="terms" rows={3} value={doc.terms ?? ""} onChange={(e) => set("terms", e.target.value)} />
        </Field>
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="internal_note">Internal note (never printed)</FieldLabel>
          <Input id="internal_note" value={doc.internal_note ?? ""} onChange={(e) => set("internal_note", e.target.value)} />
        </Field>
      </section>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          Save draft
        </Button>
      </div>
    </form>
  );
}
