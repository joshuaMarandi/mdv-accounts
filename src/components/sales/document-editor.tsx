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
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect } from "@/components/patterns/search-select";
import { saveDocument, type DocInput, type LineInput } from "@/app/(app)/sales/actions";
import { KINDS, money, OTHER_UNIT, slugFor, UNITS } from "@/lib/sales";
import { cardNumber, computeTotals, totalLines } from "@/lib/totals";
import { amountInWords, validityLine } from "@/lib/document-text";

export type EditorCustomer = { id: string; name: string; currency: string; terms_days: number; tin: string | null };
export type EditorProduct = { id: string; code: string | null; name: string; description: string | null; unit: string; unit_price: number; currency: string; vat_rate: number };
type Line = LineInput & { key: string; customUnit?: boolean };

const n = (v: unknown) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
let seq = 0;
const newKey = () => `l${++seq}`;

/** A line's amount: quantity x price (the discount and VAT are on the whole document). */
const lineAmount = (l: LineInput) => r2(n(l.quantity) * n(l.unit_price));
/** A quotation is valid for 7 days from its date. */
const VALID_DAYS = 7;
const plusDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const todayEAT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());

const blankLine = (): Line => ({ key: newKey(), description: "", quantity: 1, unit: "item", unit_price: "", discount_pct: 0, vat_rate: 0 });

export function DocumentEditor({
  id,
  type,
  initial,
  initialLines,
  customers,
  products,
  projects,
  vatRate,
  onSaved,
  onCancel,
}: {
  id: string | null;
  type: string;
  initial: DocInput;
  initialLines: LineInput[];
  customers: EditorCustomer[];
  products: EditorProduct[];
  projects: { id: string; code: string; name: string }[];
  /** The VAT rate this document gets: the company rate when VAT is on, 0 when off (or its source's rate). */
  vatRate: number;
  /** In a sheet: called with the saved document's id instead of opening its page. */
  onSaved?: (id: string) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const kind = KINDS[slugFor(type)];
  const isDN = type === "delivery_note";
  // A quotation's valid-until is filled in: 7 days after its date.
  const [doc, setDoc] = React.useState<DocInput>(() =>
    type === "quotation" && !initial.valid_until ? { ...initial, valid_until: plusDays(initial.issue_date || todayEAT(), VALID_DAYS) } : initial,
  );
  const [lines, setLines] = React.useState<Line[]>(() =>
    initialLines.length ? initialLines.map((l) => ({ ...l, key: newKey(), customUnit: !UNITS.includes(l.unit) })) : [blankLine()],
  );
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof DocInput>(k: K, v: DocInput[K]) => setDoc((d) => ({ ...d, [k]: v }));
  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const customer = customers.find((c) => c.id === doc.customer_id);

  const totals = computeTotals(lines.map(lineAmount), n(doc.discount_pct), vatRate);
  const cur = doc.currency ?? "TZS";

  function pickProduct(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return setLine(key, { product_id: null });
    setLine(key, { product_id: p.id, description: p.description || p.name, unit: p.unit, unit_price: p.unit_price, customUnit: !UNITS.includes(p.unit) });
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!doc.customer_id) return toast.error("Choose the customer.");
    const kept = lines.filter((l) => String(l.description).trim());
    if (!kept.length) return toast.error("Add at least one line.");
    if (kept.some((l) => !String(l.unit).trim())) return toast.error("Enter the unit name for each line set to Other.");
    const clean: LineInput[] = kept.map((l) => ({
      product_id: l.product_id ?? null,
      source_line_id: l.source_line_id ?? null,
      description: l.description,
      quantity: l.quantity,
      unit: String(l.unit).trim(),
      unit_price: l.unit_price,
      discount_pct: 0,
      vat_rate: 0,
    }));
    setBusy(true);
    const res = await saveDocument(id, { ...doc, prices_include_vat: false, notes: null }, clean);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(id ? "Draft saved." : `${kind.label} saved as a draft.`);
    if (onSaved) return onSaved(res.data.id);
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
          <Input
            id="issue_date"
            type="date"
            value={doc.issue_date ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              // A quotation's valid-until follows its date (7 days on).
              setDoc((d) => ({ ...d, issue_date: v, ...(type === "quotation" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? { valid_until: plusDays(v, VALID_DAYS) } : {}) }));
            }}
          />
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
            <Input id="valid_until" type="date" value={doc.valid_until ?? ""} readOnly aria-readonly="true" className="bg-muted/40" />
            <FieldDescription>Filled in: {VALID_DAYS} days after the date.</FieldDescription>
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
            <Field>
              <FieldLabel htmlFor="discount_pct">Discount (%)</FieldLabel>
              <Input id="discount_pct" type="number" min={0} max={100} step="0.01" value={String(doc.discount_pct ?? 0)} onChange={(e) => set("discount_pct", e.target.value)} className="h-10" />
              <FieldDescription>On the whole {type === "quotation" ? "proforma invoice" : kind.label.toLowerCase()}, before VAT.</FieldDescription>
            </Field>
          </>
        ) : null}
        <Field className="md:col-span-3">
          <FieldLabel htmlFor="subject">Purpose (for)</FieldLabel>
          <Input id="subject" value={doc.subject ?? ""} onChange={(e) => set("subject", e.target.value)} placeholder="For example: FMS subscription, January to December 2027" />
          <FieldDescription>Shown as &quot;For&quot; in the email. Separate several purposes with a semicolon (;).</FieldDescription>
        </Field>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Lines</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>
            <Plus /> Add line
          </Button>
        </div>
        <div className="space-y-3">
          {lines.map((l) => {
            return (
              <div key={l.key} className="grid gap-2 rounded-lg border p-3 lg:grid-cols-[1.4fr_2fr_0.7fr_1fr_1fr_1fr_auto] lg:items-end">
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
                  <Select value={l.customUnit ? OTHER_UNIT : l.unit} onValueChange={(v) => setLine(l.key, v === OTHER_UNIT ? { customUnit: true, unit: "" } : { customUnit: false, unit: v })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                      <SelectItem value={OTHER_UNIT}>Other</SelectItem>
                    </SelectContent>
                  </Select>
                  {l.customUnit ? (
                    <Input aria-label="Unit name" aria-required placeholder="Unit name" maxLength={30} value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} required className="mt-1" />
                  ) : null}
                </Field>
                {!isDN ? (
                  <>
                    <Field>
                      <FieldLabel className="text-xs">Price</FieldLabel>
                      <Input type="number" min={0} step="0.01" value={String(l.unit_price)} onChange={(e) => setLine(l.key, { unit_price: e.target.value })} />
                    </Field>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Amount</p>
                      <p className="h-9 pt-2 font-medium tabular-nums">{money(lineAmount(l), cur)}</p>
                    </div>
                  </>
                ) : (
                  <div className="lg:col-span-2" />
                )}
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
        </div>
        {!isDN ? (
          <dl className="ml-auto grid w-full max-w-sm grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-muted/60 p-4 text-sm">
            {totalLines(totals, cur).map((t) => (
              <div key={t.label} className="contents">
                <dt className={t.strong ? "font-semibold text-primary" : "text-muted-foreground"}>{t.label}</dt>
                <dd className={t.strong ? "text-right font-semibold text-primary tabular-nums" : "text-right tabular-nums"}>
                  {t.minus && t.value ? "- " : ""}
                  {cardNumber(t.value)}
                </dd>
              </div>
            ))}
            <p className="col-span-2 mt-1 border-t pt-2 text-xs">
              <span className="text-muted-foreground">Total in words: </span>
              {amountInWords(totals.grand, cur)}
            </p>
            {vatRate === 0 ? <p className="col-span-2 mt-1 text-xs text-muted-foreground">VAT is off in the company settings.</p> : null}
          </dl>
        ) : null}
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-5 md:grid-cols-2">
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="terms">Terms and conditions (printed)</FieldLabel>
          {type === "quotation" && doc.issue_date && doc.valid_until ? (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-sm">
              <span className="text-muted-foreground">First line, added automatically: </span>
              {validityLine({ type, issue_date: doc.issue_date, valid_until: doc.valid_until ?? null })}
            </p>
          ) : null}
          <Textarea id="terms" rows={3} value={doc.terms ?? ""} onChange={(e) => set("terms", e.target.value)} />
        </Field>
        <Field className="md:col-span-2">
          <FieldLabel htmlFor="internal_note">Internal note (never printed)</FieldLabel>
          <Input id="internal_note" value={doc.internal_note ?? ""} onChange={(e) => set("internal_note", e.target.value)} />
        </Field>
      </section>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="h-10" onClick={() => (onCancel ? onCancel() : router.back())}>
          Cancel
        </Button>
        <Button type="submit" className="h-10" disabled={busy}>
          {busy ? "Saving..." : "Save draft"}
        </Button>
      </div>
    </form>
  );
}
