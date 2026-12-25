"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Download, Mail, MoreHorizontal, Split, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { allocatePayment, confirmPayment, rejectPayment, removeAllocation, sendReceipt } from "@/app/(app)/payments/actions";
import { money } from "@/lib/sales";

export function PaymentActions({
  payment,
  recipients,
  customerId,
  canEdit,
  openInvoices,
  allocations,
}: {
  payment: { id: string; status: string; unallocated: number; currency: string; receipt: string | null };
  recipients: { email: string; name: string | null }[];
  customerId: string;
  canEdit: boolean;
  openInvoices: { id: string; number: string; due_date: string | null; balance: number }[];
  allocations: { id: string; amount: number; number: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [mode, setMode] = React.useState<null | "reject" | "receipt" | "allocate">(null);
  const [text, setText] = React.useState("");
  const [amounts, setAmounts] = React.useState<Record<string, string>>({});
  const [picked, setPicked] = React.useState<string[]>(() => recipients.map((r) => r.email));

  async function run(p: Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setBusy(true);
    const res = await p;
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(done);
    setMode(null);
    setText("");
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {payment.status === "pending" && canEdit ? (
        <>
          <Button className="h-10" disabled={busy} onClick={() => run(confirmPayment(payment.id, recipients.length > 0), "Confirmed; receipt numbered")}>
            <Check /> Confirm (seen in the bank)
          </Button>
          <Button variant="outline" className="h-10" onClick={() => setMode("reject")}>
            <X /> Reject
          </Button>
        </>
      ) : null}
      {payment.status !== "rejected" && payment.unallocated > 0 && openInvoices.length && canEdit ? (
        <Button variant="outline" className="h-10" onClick={() => setMode("allocate")}>
          <Split /> Use the credit
        </Button>
      ) : null}
      {payment.status === "confirmed" ? (
        <Button asChild variant="outline" className="h-10">
          <a href={`/api/payments/${payment.id}/receipt`} target="_blank" rel="noopener">
            <Download /> Receipt
          </a>
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" className="size-10" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {payment.status === "confirmed" ? (
            <DropdownMenuItem
              onSelect={() => {
                setPicked(recipients.map((r) => r.email));
                setMode("receipt");
              }}
            >
              <Mail className="size-4" /> Email the receipt
            </DropdownMenuItem>
          ) : null}
          {canEdit
            ? allocations.map((a) => (
                <DropdownMenuItem key={a.id} disabled={busy} onSelect={() => run(removeAllocation(a.id, payment.id), `Taken off ${a.number}`)}>
                  <Undo2 className="size-4" /> Take {money(a.amount, payment.currency)} off {a.number}
                </DropdownMenuItem>
              ))
            : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={mode === "reject"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject payment</DialogTitle>
            <DialogDescription>The money was not received. Its allocations are taken off the invoices.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="why">Reason</FieldLabel>
            <Input id="why" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy || !text.trim()} onClick={() => run(rejectPayment(payment.id, text.trim()), "Rejected")}>
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "receipt"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Email the receipt</DialogTitle>
            <DialogDescription>The receipt goes as a PDF to the contacts set to get payment receipts.</DialogDescription>
          </DialogHeader>
          {recipients.length ? (
            <div className="space-y-2">
              {recipients.map((r) => (
                <label key={r.email} className="flex min-h-10 items-center gap-3 rounded-md border px-3 text-sm">
                  <Checkbox checked={picked.includes(r.email)} onCheckedChange={(c) => setPicked((x) => (c === true ? [...x, r.email] : x.filter((e) => e !== r.email)))} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.name || r.email}</span>
                    {r.name ? <span className="block truncate text-xs text-muted-foreground">{r.email}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No contact is set to get payment receipts.{" "}
              <Link className="text-primary hover:underline" href={`/customers/${customerId}?contacts=1`}>
                Open the contacts
              </Link>
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !picked.length} onClick={() => run(sendReceipt(payment.id, picked), "Receipt on its way")}>
              <Mail /> {busy ? "Sending..." : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "allocate"} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Use the credit</DialogTitle>
            <DialogDescription>{money(payment.unallocated, payment.currency)} of this payment is not used yet. Leave the amounts empty to pay the oldest invoices first.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {openInvoices.map((inv) => (
              <div key={inv.id} className="grid grid-cols-[1fr_9rem] items-center gap-2">
                <span className="text-sm">
                  {inv.number} <span className="text-muted-foreground">owes {money(inv.balance, payment.currency)}</span>
                </span>
                <Input type="number" min={0} step="0.01" value={amounts[inv.id] ?? ""} onChange={(e) => setAmounts((s) => ({ ...s, [inv.id]: e.target.value }))} aria-label={`Amount for ${inv.number}`} />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                const list = Object.entries(amounts).map(([invoice_id, v]) => ({ invoice_id, amount: Number(v) })).filter((a) => a.amount > 0);
                void run(allocatePayment(payment.id, list.length ? list : null), "Credit used");
              }}
            >
              Use it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
