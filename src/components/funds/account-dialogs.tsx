"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { saveAccount, saveTransfer, type AccountValues } from "@/app/(app)/funds/actions";
import { todayISO } from "@/lib/utils";

const SHARED = "__shared__";

export function AccountDialog({ account, projects }: { account?: AccountValues & { id: string }; projects: { id: string; code: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState<AccountValues>(account ?? { name: "", kind: "bank", bank_name: "", number: "", currency: "TZS", opening_balance: 0, opening_date: todayISO(), project_id: null, active: true });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {account ? (
          <Button variant="ghost" size="icon" aria-label={`Change ${account.name}`}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button className="h-10">
            <Plus /> New account
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveAccount(account?.id ?? null, v);
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Account saved");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>{account ? account.name : "New money account"}</DialogTitle>
            <DialogDescription>A bank account, mobile money wallet or cash box where money comes in and goes out.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="CRDB operations" required />
            </Field>
            <Field>
              <FieldLabel htmlFor="kind">Kind</FieldLabel>
              <Select value={v.kind} onValueChange={(x) => setV({ ...v, kind: x as AccountValues["kind"] })}>
                <SelectTrigger id="kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bank">Bank account</SelectItem>
                  <SelectItem value="mobile_money">Mobile money</SelectItem>
                  <SelectItem value="cash">Cash</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="currency">Currency</FieldLabel>
              <Select value={v.currency} onValueChange={(x) => setV({ ...v, currency: x as "TZS" | "USD" })}>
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
              <FieldLabel htmlFor="bank">Bank or provider</FieldLabel>
              <Input id="bank" value={v.bank_name ?? ""} onChange={(e) => setV({ ...v, bank_name: e.target.value })} placeholder="CRDB, NMB, Vodacom" />
            </Field>
            <Field>
              <FieldLabel htmlFor="number">Account or till number</FieldLabel>
              <Input id="number" value={v.number ?? ""} onChange={(e) => setV({ ...v, number: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="opening">Opening balance</FieldLabel>
              <Input id="opening" type="number" step="0.01" value={String(v.opening_balance)} onChange={(e) => setV({ ...v, opening_balance: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="opening_date">On</FieldLabel>
              <Input id="opening_date" type="date" value={v.opening_date} onChange={(e) => setV({ ...v, opening_date: e.target.value })} />
              <FieldDescription>Money before this date is not counted.</FieldDescription>
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="project">Belongs to</FieldLabel>
              <Select value={v.project_id ?? SHARED} onValueChange={(x) => setV({ ...v, project_id: x === SHARED ? null : x })}>
                <SelectTrigger id="project" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SHARED}>Shared by all projects</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="font-medium">In use</span>
            <Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TransferDialog({ accounts }: { accounts: { id: string; name: string; currency: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState({ from_account_id: accounts[0]?.id ?? "", to_account_id: accounts[1]?.id ?? "", transfer_date: todayISO(), amount: "", reference: "", notes: "" });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-10" disabled={accounts.length < 2}>
          <ArrowRightLeft /> Transfer
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveTransfer({ ...v, amount: Number(v.amount) });
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Transfer recorded");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>Transfer between accounts</DialogTitle>
            <DialogDescription>Moves money from one account to another; it is neither income nor expense.</DialogDescription>
          </DialogHeader>
          {(["from_account_id", "to_account_id"] as const).map((k) => (
            <Field key={k}>
              <FieldLabel>{k === "from_account_id" ? "From" : "To"}</FieldLabel>
              <Select value={v[k]} onValueChange={(x) => setV({ ...v, [k]: x })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="t-date">Date</FieldLabel>
              <Input id="t-date" type="date" value={v.transfer_date} onChange={(e) => setV({ ...v, transfer_date: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="t-amount">Amount</FieldLabel>
              <Input id="t-amount" type="number" min={0} step="0.01" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="t-ref">Reference</FieldLabel>
            <Input id="t-ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Record transfer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
