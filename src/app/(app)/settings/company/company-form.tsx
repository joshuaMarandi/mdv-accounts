"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { saveCompany, type CompanyValues } from "./actions";

const FIELDS: { name: keyof CompanyValues; label: string; hint?: string; type?: string; wide?: boolean }[] = [
  { name: "name", label: "Short name", hint: "Shown in the menu and emails." },
  { name: "legal_name", label: "Registered name", hint: "As on the letterhead and tax invoices." },
  { name: "tin", label: "TIN" },
  { name: "vrn", label: "VRN (VAT registration number)" },
  { name: "address", label: "Physical address", hint: "Street, building or plot, as on the letterhead." },
  { name: "po_box", label: "P.O. Box", hint: "The number only, for example 705. Printed on the company seal." },
  { name: "city", label: "City" },
  { name: "country", label: "Country" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "email", label: "Email for documents", type: "email" },
  { name: "website", label: "Website" },
];

export function CompanyForm({ id, initial, canEdit }: { id: string; initial: CompanyValues; canEdit: boolean }) {
  const router = useRouter();
  const [values, setValues] = React.useState<CompanyValues>(initial);
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof CompanyValues, v: string | boolean) => setValues((s) => ({ ...s, [k]: v }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await saveCompany(id, values);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Company details saved.");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <fieldset disabled={!canEdit || busy} className="grid gap-4 md:grid-cols-2">
        {FIELDS.map((f) => (
          <Field key={f.name} className={f.wide ? "md:col-span-2" : undefined}>
            <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
            <Input id={f.name} type={f.type ?? "text"} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} required={f.name === "name"} />
            {f.hint ? <FieldDescription>{f.hint}</FieldDescription> : null}
          </Field>
        ))}
        <Field>
          <FieldLabel htmlFor="base_currency">Main currency</FieldLabel>
          <Select value={String(values.base_currency)} onValueChange={(v) => set("base_currency", v)}>
            <SelectTrigger id="base_currency" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TZS">TZS (Tanzanian shilling)</SelectItem>
              <SelectItem value="USD">USD (US dollar)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="vat_enabled">VAT</FieldLabel>
          <label className="flex h-10 items-center justify-between rounded-lg border px-3 text-sm">
            <span>{values.vat_enabled ? "On: VAT is added at the rate below" : "Off: the VAT line reads 0"}</span>
            <Switch id="vat_enabled" checked={Boolean(values.vat_enabled)} onCheckedChange={(c) => set("vat_enabled", c)} />
          </label>
          <FieldDescription>Applies to new documents and drafts when they are saved. Documents already sent keep theirs.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="vat_rate">VAT rate (%)</FieldLabel>
          <Input id="vat_rate" type="number" min={0} max={100} step="0.01" value={String(values.vat_rate ?? "")} onChange={(e) => set("vat_rate", e.target.value)} disabled={!values.vat_enabled} />
          <FieldDescription>18% in Tanzania.</FieldDescription>
        </Field>
      </fieldset>
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={busy} className="h-10">
            {busy ? "Saving..." : "Save"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">You can view these details. The director or finance manager changes them.</p>
      )}
    </form>
  );
}
