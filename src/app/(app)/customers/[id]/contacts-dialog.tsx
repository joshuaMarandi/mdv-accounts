"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { CONTACT_DOCUMENT_NAMES, CONTACT_DOCUMENTS, type ContactDocument } from "@/lib/contacts";
import { saveContacts, type ContactValues } from "../actions";

type Row = ContactValues & { key: string };
let seq = 0;
const blank = (): Row => ({ key: `c${++seq}`, name: "", position: "", email: "", phone: "", receives_email: true, documents: [...CONTACT_DOCUMENTS] });

/**
 * A company's contact people, each with their own settings: whether they get emails, and which documents
 * (quotation and proforma invoice, invoice, payment receipt). A document goes only to the contacts set to
 * receive it. Opens by itself after a new company is added (?contacts=1).
 */
export function ContactsDialog({ customerId, customerName, initial, canEdit }: { customerId: string; customerName: string; initial: (ContactValues & { id: string })[]; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = React.useState(params.get("contacts") === "1");
  const [rows, setRows] = React.useState<Row[]>(() => initial.map((c) => ({ ...c, key: c.id })));
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  const change = (key: string, patch: Partial<Row>) => {
    setDirty(true);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const toggleDoc = (key: string, doc: ContactDocument, on: boolean) => {
    setDirty(true);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, documents: on ? [...new Set([...r.documents, doc])] : r.documents.filter((d) => d !== doc) } : r)));
  };

  function onOpenChange(o: boolean) {
    setOpen(o);
    if (o) {
      setRows(initial.map((c) => ({ ...c, key: c.id })));
      setDirty(false);
    } else if (params.get("contacts")) {
      // Drop ?contacts=1 so a reload does not open it again.
      const q = new URLSearchParams(params.toString());
      q.delete("contacts");
      router.replace(`${pathname}${q.size ? `?${q.toString()}` : ""}`, { scroll: false });
    }
  }

  async function onSave() {
    const list = rows.filter((r) => r.name.trim() || r.email?.trim());
    if (list.some((r) => !r.name.trim())) return toast.error("Each contact needs a name.");
    setBusy(true);
    const res = await saveContacts(
      customerId,
      list.map(({ key, ...r }) => {
        void key;
        return r;
      }),
    );
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success("Contacts saved.");
    setDirty(false);
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-10">
          <Users /> {canEdit ? "Manage contacts" : "View contacts"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Contacts of {customerName}</DialogTitle>
          <DialogDescription>Each contact chooses whether they get emails and which documents. A document is sent only to the contacts set to receive it, and each one gets their own Accept and Reject link on quotations.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {rows.length === 0 ? <p className="text-sm text-muted-foreground">No contacts yet. Add the people who should get documents.</p> : null}
          {rows.map((r, i) => (
            <fieldset key={r.key} className="space-y-3 rounded-lg border p-3" disabled={!canEdit}>
              <legend className="sr-only">Contact {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field>
                  <FieldLabel htmlFor={`name-${r.key}`}>Name</FieldLabel>
                  <Input id={`name-${r.key}`} className="h-10" value={r.name} onChange={(e) => change(r.key, { name: e.target.value })} aria-required="true" />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`position-${r.key}`}>Position</FieldLabel>
                  <Input id={`position-${r.key}`} className="h-10" value={r.position ?? ""} onChange={(e) => change(r.key, { position: e.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`email-${r.key}`}>Email</FieldLabel>
                  <Input id={`email-${r.key}`} type="email" className="h-10" value={r.email ?? ""} onChange={(e) => change(r.key, { email: e.target.value })} aria-required={r.receives_email} />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`phone-${r.key}`}>Phone</FieldLabel>
                  <Input id={`phone-${r.key}`} type="tel" className="h-10" value={r.phone ?? ""} onChange={(e) => change(r.key, { phone: e.target.value })} />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-3">
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <Switch checked={r.receives_email} onCheckedChange={(c) => change(r.key, { receives_email: c })} aria-label={`${r.name || "This contact"} gets emails`} />
                  Gets emails
                </label>
                <div className={r.receives_email ? "flex flex-wrap gap-x-5 gap-y-1" : "flex flex-wrap gap-x-5 gap-y-1 opacity-50"} role="group" aria-label="Documents this contact gets">
                  {CONTACT_DOCUMENTS.map((doc) => (
                    <label key={doc} className="flex min-h-10 items-center gap-2 text-sm">
                      <Checkbox checked={r.documents.includes(doc)} disabled={!r.receives_email || !canEdit} onCheckedChange={(c) => toggleDoc(r.key, doc, c === true)} />
                      {CONTACT_DOCUMENT_NAMES[doc]}
                    </label>
                  ))}
                </div>
                {canEdit ? (
                  <ConfirmDialog
                    title={`Remove ${r.name || "this contact"}?`}
                    description="They will no longer get documents. Save to apply."
                    confirmLabel="Remove contact"
                    destructive
                    trigger={
                      <Button type="button" variant="ghost" className="ml-auto h-10 text-danger">
                        <Trash2 /> Remove
                      </Button>
                    }
                    onConfirm={() => {
                      setDirty(true);
                      setRows((rs) => rs.filter((x) => x.key !== r.key));
                    }}
                  />
                ) : null}
              </div>
            </fieldset>
          ))}
          {canEdit ? (
            <Button type="button" variant="outline" className="h-10" onClick={() => setRows((rs) => [...rs, blank()])}>
              <Plus /> Add contact
            </Button>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {canEdit ? "Cancel" : "Close"}
          </Button>
          {canEdit ? (
            <Button type="button" disabled={busy || !dirty} onClick={onSave}>
              {busy ? "Saving..." : "Save contacts"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
