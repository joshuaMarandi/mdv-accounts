"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Check, Copy, Download, FileMinus, FilePlus2, Link2Off, MoreHorizontal, Pencil, RotateCcw, Send, Trash2, Truck, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { convertDocument, deleteDraft, markDocument, reviseQuotation, revokeLink, sendDocument, voidDocument, writeOff } from "@/app/(app)/sales/actions";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { DocumentEditorSheet } from "@/components/sales/document-editor-sheet";
import { KINDS, money, slugFor } from "@/lib/sales";

export type ActionDoc = { id: string; type: string; status: string; number: string | null; balance: number; currency: string; publicUrl: string | null; shown: string; revision?: number; hasInvoice?: boolean; customerId?: string };
export type ActionCan = { edit: boolean; del: boolean; approve: boolean; invoice: boolean; deliveryNote: boolean; creditNote: boolean; payment: boolean; writeOff: boolean };
export type Recipient = { label: string; value: string };

type Mode = null | "send" | "remind" | "deliver" | "void" | "writeoff" | "decline" | "delete" | "cancel" | "revise";

export function DocumentActions({ doc, can, emails, phones }: { doc: ActionDoc; can: ActionCan; emails: Recipient[]; phones: Recipient[] }) {
  const router = useRouter();
  const kind = KINDS[slugFor(doc.type)];
  const slug = slugFor(doc.type);
  const [mode, setMode] = React.useState<Mode>(null);
  const [busy, setBusy] = React.useState(false);
  const draft = doc.status === "draft";
  const openInvoice = doc.type === "invoice" && (doc.status === "sent" || doc.status === "partly_paid");

  async function run<T>(p: Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: string, after?: (data: T) => void) {
    setBusy(true);
    const res = await p;
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    toast.success(done);
    setMode(null);
    if (after) after(res.data);
    else router.refresh();
    return true;
  }

  const convert = (to: string, label: string) => run(convertDocument(doc.id, to), `${label} made as a draft`, (d) => router.push(d.href));
  const sendLabel = doc.type === "credit_note" ? "Approve" : doc.type === "delivery_note" ? "Issue" : draft ? "Send" : "Send again";
  // Send again: never for an accepted quotation; a rejected one goes out as its next revision.
  const rejected = doc.type === "quotation" && doc.status === "declined";
  const canSend =
    (draft && (doc.type !== "credit_note" ? can.edit : can.approve)) ||
    (rejected && can.edit) ||
    (!draft && ["sent", "partly_paid", "issued", "approved"].includes(doc.status) && doc.type !== "delivery_note" && can.edit);

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {draft && can.edit ? (
        <DocumentEditorSheet
          type={doc.type}
          id={doc.id}
          openParam="edit"
          trigger={
            <Button variant="outline" className="h-10">
              <Pencil /> Change
            </Button>
          }
        />
      ) : null}
      {canSend ? (
        <Button className="h-10" onClick={() => setMode("send")}>
          {doc.type === "credit_note" && draft ? <Check /> : <Send />} {sendLabel}
        </Button>
      ) : null}
      {rejected && can.edit ? (
        <Button variant="outline" className="h-10" disabled={busy} onClick={() => setMode("revise")}>
          <RotateCcw /> Change first
        </Button>
      ) : null}
      {openInvoice && can.payment ? (
        <Button asChild className="h-10">
          <Link href={`/payments/new?invoice=${doc.id}`}>
            <Wallet /> Record payment
          </Link>
        </Button>
      ) : null}
      {doc.type === "quotation" && doc.status === "sent" && can.edit ? (
        <>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => run(markDocument(doc.id, doc.type, "accepted"), "Marked accepted. A draft invoice was made.")}>
            <Check /> Accepted
          </Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => setMode("decline")}>
            <X /> Rejected
          </Button>
        </>
      ) : null}
      {doc.type === "quotation" && ["sent", "accepted"].includes(doc.status) && !doc.hasInvoice && can.invoice ? (
        <Button variant="outline" className="h-10" disabled={busy} onClick={() => convert("invoice", "Invoice")}>
          <FilePlus2 /> Make invoice
        </Button>
      ) : null}
      {doc.type === "delivery_note" && ["draft", "issued"].includes(doc.status) && can.edit ? (
        <Button className="h-10" onClick={() => setMode("deliver")}>
          <Truck /> Delivered
        </Button>
      ) : null}
      <Button asChild variant="outline" className="h-10">
        <a href={`/api/documents/${doc.id}/pdf`} target="_blank" rel="noopener">
          <Download /> PDF
        </a>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="size-10" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {doc.publicUrl ? (
            <DropdownMenuItem
              onSelect={() => {
                void navigator.clipboard.writeText(doc.publicUrl!);
                toast.success("Link copied.");
              }}
            >
              <Copy className="size-4" /> Copy the customer link
            </DropdownMenuItem>
          ) : null}
          {openInvoice ? (
            <DropdownMenuItem onSelect={() => setMode("remind")}>
              <Send className="size-4" /> Send a reminder
            </DropdownMenuItem>
          ) : null}
          {doc.type !== "credit_note" && can[doc.type === "invoice" ? "invoice" : doc.type === "quotation" ? "invoice" : "deliveryNote"] ? (
            <DropdownMenuItem disabled={busy} onSelect={() => convert(doc.type, "Copy")}>
              <Copy className="size-4" /> Duplicate as a new draft
            </DropdownMenuItem>
          ) : null}
          {(doc.type === "quotation" || doc.type === "invoice") && !draft && !["void", "declined", "cancelled"].includes(doc.status) && can.deliveryNote ? (
            <DropdownMenuItem disabled={busy} onSelect={() => convert("delivery_note", "Delivery note")}>
              <Truck className="size-4" /> Make delivery note
            </DropdownMenuItem>
          ) : null}
          {doc.type === "invoice" && !draft && doc.status !== "void" && can.creditNote ? (
            <DropdownMenuItem disabled={busy} onSelect={() => convert("credit_note", "Credit note")}>
              <FileMinus className="size-4" /> Make credit note
            </DropdownMenuItem>
          ) : null}
          {openInvoice && can.writeOff ? (
            <DropdownMenuItem onSelect={() => setMode("writeoff")}>
              <FileMinus className="size-4" /> Write off what is owed
            </DropdownMenuItem>
          ) : null}
          {doc.type === "quotation" && ["draft", "sent"].includes(doc.status) && can.edit ? (
            <DropdownMenuItem disabled={busy} onSelect={() => setMode("cancel")}>
              <Ban className="size-4" /> Cancel quotation
            </DropdownMenuItem>
          ) : null}
          {doc.type === "delivery_note" && ["draft", "issued"].includes(doc.status) && can.edit ? (
            <DropdownMenuItem disabled={busy} onSelect={() => setMode("cancel")}>
              <Ban className="size-4" /> Cancel delivery note
            </DropdownMenuItem>
          ) : null}
          {doc.publicUrl && can.edit ? (
            <DropdownMenuItem disabled={busy} onSelect={() => run(revokeLink(doc.id, doc.type), "The customer link is off")}>
              <Link2Off className="size-4" /> Turn the customer link off
            </DropdownMenuItem>
          ) : null}
          {(doc.type === "invoice" || doc.type === "credit_note") && !draft && doc.status !== "void" && can.approve ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setMode("void")}>
                <Ban className="size-4" /> Void
              </DropdownMenuItem>
            </>
          ) : null}
          {draft && can.del ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setMode("delete")}>
                <Trash2 className="size-4" /> Delete draft
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <SendDialog open={mode === "send" || mode === "remind"} reminder={mode === "remind"} onClose={() => setMode(null)} doc={doc} title={mode === "remind" ? "Send a reminder" : `${sendLabel} ${kind.label.toLowerCase()}`} emails={emails} phones={phones} busy={busy} onSend={(o) => run(sendDocument(doc.id, { ...o, reminder: mode === "remind" }), mode === "remind" ? "Reminder on its way" : draft ? `${kind.label} ${doc.type === "credit_note" ? "approved" : doc.type === "delivery_note" ? "issued" : "sent"}` : "Sent again", (d) => {
        if (d.queued) toast.info(`${d.queued} message${d.queued > 1 ? "s" : ""} going out.`);
        router.refresh();
      })} />
      <ReasonDialog open={mode === "deliver"} title="Delivered" description="Who received the goods (name and position)." label="Received by" onClose={() => setMode(null)} busy={busy} onSubmit={(text) => run(markDocument(doc.id, doc.type, "delivered", { received_by: text }), "Marked delivered")} />
      <ReasonDialog open={mode === "void"} title={`Void ${doc.number ?? ""}`} description="The document keeps its number and shows VOID. This cannot be undone." label="Reason" danger onClose={() => setMode(null)} busy={busy} onSubmit={(text) => run(voidDocument(doc.id, doc.type, text), "Voided")} />
      <ReasonDialog open={mode === "decline"} title="Rejected" description="Why the customer rejected it. It shows on the quotation, under its stamp and in its history." label="Reason" danger onClose={() => setMode(null)} busy={busy} onSubmit={(text) => run(markDocument(doc.id, doc.type, "declined", { reason: text }), "Marked rejected.")} />
      <ConfirmDialog
        open={mode === "revise"}
        onOpenChange={(o) => !o && setMode(null)}
        title={`Revise ${doc.number ?? "the quotation"}?`}
        description={`It goes back to a draft as Rev ${(doc.revision ?? 1) + 1}, with the same number. The earlier revision and the customer's reason stay in the history. Change it, then send it again.`}
        confirmLabel="Change first"
        onConfirm={async () => {
          await run(reviseQuotation(doc.id), `Rev ${(doc.revision ?? 1) + 1} is ready to change and send.`);
        }}
      />
      <ConfirmDialog
        open={mode === "cancel"}
        onOpenChange={(o) => !o && setMode(null)}
        title={`Cancel this ${kind.label.toLowerCase()}?`}
        description="It stays in the records as cancelled."
        confirmLabel={`Cancel ${kind.label.toLowerCase()}`}
        destructive
        onConfirm={async () => {
          await run(markDocument(doc.id, doc.type, "cancelled"), "Cancelled.");
        }}
      />
      <ConfirmDialog
        open={mode === "delete"}
        onOpenChange={(o) => !o && setMode(null)}
        title="Delete this draft?"
        description="It has no number yet, so nothing else changes."
        confirmLabel="Delete draft"
        destructive
        onConfirm={async () => {
          await run(deleteDraft(doc.id, doc.type), "Draft deleted.", () => router.push(`/sales/${slug}`));
        }}
      />
      <WriteOffDialog open={mode === "writeoff"} balance={doc.balance} currency={doc.currency} onClose={() => setMode(null)} busy={busy} onSubmit={(amount, reason) => run(writeOff(doc.id, amount, reason), "Written off with a credit note")} />
    </div>
  );
}

function SendDialog({ open, onClose, doc, title, emails, phones, busy, onSend, reminder }: { open: boolean; onClose: () => void; doc: ActionDoc; title: string; emails: Recipient[]; phones: Recipient[]; busy: boolean; reminder: boolean; onSend: (o: { emails: string[]; phones: string[]; note: string }) => void }) {
  const [pickedE, setPickedE] = React.useState<string[]>(() => emails.map((e) => e.value));
  const [pickedP, setPickedP] = React.useState<string[]>([]);
  const [note, setNote] = React.useState("");
  const issueOnly = doc.type === "delivery_note" || doc.type === "credit_note";
  const rejected = doc.type === "quotation" && doc.status === "declined";
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {rejected ? `It goes out as Rev ${(doc.revision ?? 1) + 1} with the same number; the rejection stays in the history. ` : ""}
            {doc.status === "draft" ? "It gets its number now and can no longer be changed. " : ""}
            The email carries the PDF{doc.type === "quotation" ? " and Accept and Reject buttons, each recipient with their own link" : ""}
            {doc.type === "invoice" ? `; amount due ${money(doc.balance, doc.currency)}` : ""}.{issueOnly ? " Sending to the customer is optional." : ""}
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Email to</legend>
          {emails.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No contact is set to receive this document by email.{" "}
              {doc.customerId ? (
                <Link href={`/customers/${doc.customerId}?contacts=1`} className="text-primary underline-offset-4 hover:underline">
                  Set it in the customer&apos;s contacts
                </Link>
              ) : null}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Only the contacts set to receive it. Change who gets what in the customer&apos;s contacts.</p>
          )}
          {emails.map((e) => (
            <label key={e.value} className="flex min-h-10 items-center gap-2 text-sm">
              <Checkbox checked={pickedE.includes(e.value)} onCheckedChange={(c) => setPickedE((s) => (c === true ? [...s, e.value] : s.filter((x) => x !== e.value)))} />
              {e.label}
            </label>
          ))}
        </fieldset>
        {phones.length ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">SMS to</legend>
            {phones.map((p) => (
              <label key={p.value} className="flex min-h-10 items-center gap-2 text-sm">
                <Checkbox checked={pickedP.includes(p.value)} onCheckedChange={(c) => setPickedP((s) => (c === true ? [...s, p.value] : s.filter((x) => x !== p.value)))} />
                {p.label}
              </label>
            ))}
          </fieldset>
        ) : null}
        <Field>
          <FieldLabel htmlFor="note">Message (optional)</FieldLabel>
          <Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={reminder ? "Kindly settle the balance this week." : "Thank you for your business."} />
          <FieldDescription>Added to the email.</FieldDescription>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || (!issueOnly && pickedE.length === 0 && pickedP.length === 0)} onClick={() => onSend({ emails: pickedE, phones: pickedP, note })}>
            <Send /> {busy ? "Sending..." : pickedE.length || pickedP.length ? `Send to ${pickedE.length + pickedP.length}` : doc.type === "credit_note" ? "Approve" : "Issue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({ open, onClose, title, description, label, busy, onSubmit, danger }: { open: boolean; onClose: () => void; title: string; description: string; label: string; busy: boolean; danger?: boolean; onSubmit: (text: string) => void }) {
  const [text, setText] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="reason">{label}</FieldLabel>
          <Input id="reason" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? "destructive" : "default"} disabled={busy || !text.trim()} onClick={() => onSubmit(text.trim())}>
            {title.split(" ")[0]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WriteOffDialog({ open, onClose, balance, currency, busy, onSubmit }: { open: boolean; onClose: () => void; balance: number; currency: string; busy: boolean; onSubmit: (amount: number, reason: string) => void }) {
  const [amount, setAmount] = React.useState(String(balance));
  const [reason, setReason] = React.useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Write off</DialogTitle>
          <DialogDescription>An approved credit note takes the amount off the invoice. It counts as a bad debt in profit and loss.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="wo-amount">Amount ({currency})</FieldLabel>
          <Input id="wo-amount" type="number" min={0} max={balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <FieldDescription>Owed: {money(balance, currency)}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="wo-reason">Reason</FieldLabel>
          <Input id="wo-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy || !reason.trim() || !(Number(amount) > 0)} onClick={() => onSubmit(Number(amount), reason.trim())}>
            Write off
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
