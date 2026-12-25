"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveDocumentSettings } from "./actions";

export type DocSettings = {
  payment_details: string;
  terms: { quotation: string; invoice: string; delivery_note: string; credit_note: string };
  prefixes: { quotation: string; invoice: string; delivery_note: string; credit_note: string; receipt: string };
  quotation_valid_days: number;
  expense_approval_limit: number;
};

/** What every document prints by default, and how numbers start. */
export function DocumentSettingsForm({ initial, canEdit }: { initial: DocSettings; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await saveDocumentSettings(v);
        setBusy(false);
        if (!res.ok) return toast.error(res.error);
        toast.success("Document settings saved");
        router.refresh();
      }}
    >
      <fieldset disabled={!canEdit || busy} className="space-y-5">
        <Field>
          <FieldLabel htmlFor="payment_details">Payment details (printed on quotations and invoices)</FieldLabel>
          <Textarea id="payment_details" rows={4} value={v.payment_details} onChange={(e) => setV({ ...v, payment_details: e.target.value })} placeholder={"CRDB Bank, account 0150XXXXXXXX, MDV Company Limited\nM-Pesa Lipa Namba XXXXXX\nUse the invoice number as the reference."} />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          {(["quotation", "invoice", "delivery_note", "credit_note"] as const).map((k) => (
            <Field key={k}>
              <FieldLabel htmlFor={`terms-${k}`}>Default terms and conditions: {k === "quotation" ? "quotation (proforma invoice)" : k.replace("_", " ")}</FieldLabel>
              <Textarea id={`terms-${k}`} rows={2} value={v.terms[k]} onChange={(e) => setV({ ...v, terms: { ...v.terms, [k]: e.target.value } })} />
            </Field>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {(["quotation", "invoice", "delivery_note", "credit_note", "receipt"] as const).map((k) => (
            <Field key={k}>
              <FieldLabel htmlFor={`prefix-${k}`}>Prefix: {k.replace("_", " ")}</FieldLabel>
              <Input id={`prefix-${k}`} value={v.prefixes[k]} maxLength={6} onChange={(e) => setV({ ...v, prefixes: { ...v.prefixes, [k]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") } })} />
            </Field>
          ))}
        </div>
        <FieldDescription>Numbers look like INV-2026-0001 and start again each year. Changing a prefix affects new numbers only.</FieldDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="valid">Quotations valid for (days)</FieldLabel>
            <Input id="valid" type="number" value="7" readOnly disabled aria-describedby="valid-hint" />
            <FieldDescription id="valid-hint">Fixed at 7 days from the quotation date. The first line of the terms and conditions says so.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="limit">Expenses above this need approval (TZS)</FieldLabel>
            <Input id="limit" type="number" min={0} step="1000" value={String(v.expense_approval_limit)} onChange={(e) => setV({ ...v, expense_approval_limit: Number(e.target.value) })} />
          </Field>
        </div>
      </fieldset>
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            Save document settings
          </Button>
        </div>
      ) : null}
    </form>
  );
}
