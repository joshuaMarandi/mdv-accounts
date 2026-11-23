"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { saveCustomer, type CustomerValues } from "./actions";

type Contact = CustomerValues["contacts"][number];

export function CustomerForm({ id, initial, cancelHref }: { id: string | null; initial: CustomerValues; cancelHref: string }) {
  const router = useRouter();
  const [v, setV] = React.useState<CustomerValues>(initial);
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof CustomerValues>(k: K, val: CustomerValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const setContact = (i: number, patch: Partial<Contact>) => setV((s) => ({ ...s, contacts: s.contacts.map((c, k) => (k === i ? { ...c, ...patch } : c)) }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await saveCustomer(id, v);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(id ? "Customer saved" : "Customer added");
    router.push(`/customers/${res.data.id}`);
    router.refresh();
  }

  const text = (k: keyof CustomerValues, label: string, opts: { type?: string; hint?: string; wide?: boolean; required?: boolean } = {}) => (
    <Field className={opts.wide ? "md:col-span-2" : undefined}>
      <FieldLabel htmlFor={k}>{label}</FieldLabel>
      <Input id={k} type={opts.type ?? "text"} value={String(v[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} required={opts.required} />
      {opts.hint ? <FieldDescription>{opts.hint}</FieldDescription> : null}
    </Field>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Customer</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="kind">Type</FieldLabel>
            <Select value={v.kind} onValueChange={(x) => set("kind", x as "company" | "person")}>
              <SelectTrigger id="kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Company or organisation</SelectItem>
                <SelectItem value="person">Person</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {text("name", "Name", { required: true })}
          {text("tin", "TIN")}
          {text("vrn", "VRN", { hint: "For VAT-registered customers." })}
          {text("email", "Email", { type: "email", hint: "Documents go here when no contact is marked for invoices." })}
          {text("phone", "Phone", { type: "tel" })}
          {text("address", "Address", { wide: true })}
          {text("city", "City")}
          {text("country", "Country")}
        </div>
      </section>
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Billing</h2>
        <div className="grid gap-4 md:grid-cols-4">
          <Field>
            <FieldLabel htmlFor="currency">Currency</FieldLabel>
            <Select value={v.currency} onValueChange={(x) => set("currency", x as "TZS" | "USD")}>
              <SelectTrigger id="currency" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TZS">TZS</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="terms_days">Payment terms (days)</FieldLabel>
            <Input id="terms_days" type="number" min={0} max={365} value={String(v.terms_days)} onChange={(e) => set("terms_days", e.target.value as never)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="credit_limit">Credit limit</FieldLabel>
            <Input id="credit_limit" type="number" min={0} value={String(v.credit_limit ?? "")} onChange={(e) => set("credit_limit", e.target.value as never)} placeholder="None" />
          </Field>
          <Field>
            <FieldLabel htmlFor="language">Emails in</FieldLabel>
            <Select value={v.language} onValueChange={(x) => set("language", x as "en" | "sw")}>
              <SelectTrigger id="language" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="sw">Kiswahili</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="notes">Notes</FieldLabel>
          <Textarea id="notes" rows={2} value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </section>
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Contacts</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => set("contacts", [{ name: "", position: "", email: "", phone: "", is_billing: true }, ...v.contacts])}>
            <Plus /> Add contact
          </Button>
        </div>
        {v.contacts.length === 0 ? <p className="text-sm text-muted-foreground">No contacts yet. Documents go to the customer&apos;s own email and phone.</p> : null}
        {v.contacts.map((c, i) => (
          <div key={c.id ?? `new-${i}`} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1.2fr_1fr_1.2fr_1fr_auto_auto] md:items-end">
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel>Position</FieldLabel>
              <Input value={c.position ?? ""} onChange={(e) => setContact(i, { position: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel>Email</FieldLabel>
              <Input type="email" value={c.email ?? ""} onChange={(e) => setContact(i, { email: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel>Phone</FieldLabel>
              <Input type="tel" value={c.phone ?? ""} onChange={(e) => setContact(i, { phone: e.target.value })} />
            </Field>
            <label className="flex h-10 items-center gap-2 text-sm whitespace-nowrap">
              <Checkbox checked={c.is_billing} onCheckedChange={(x) => setContact(i, { is_billing: x === true })} /> Gets documents
            </label>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove contact" onClick={() => set("contacts", v.contacts.filter((_, k) => k !== i))}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </section>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.push(cancelHref)}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          Save customer
        </Button>
      </div>
    </form>
  );
}

export const EMPTY_CUSTOMER: CustomerValues = { kind: "company", name: "", tin: "", vrn: "", email: "", phone: "", address: "", city: "", country: "Tanzania", currency: "TZS", terms_days: 30, credit_limit: "", language: "en", notes: "", contacts: [] };
