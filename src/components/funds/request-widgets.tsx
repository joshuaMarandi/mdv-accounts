"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { decideFundRequest, payFundRequest, saveFundRequest } from "@/app/(app)/funds/actions";
import { METHODS } from "@/lib/sales";

const NONE = "__none__";

export function NewRequestDialog({ projects, categories }: { projects: { id: string; code: string; name: string }[]; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState({ project_id: projects[0]?.id ?? "", category_id: "", purpose: "", amount: "", needed_by: "" });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10">
          <Plus /> Request funds
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveFundRequest({ project_id: v.project_id, category_id: v.category_id || null, purpose: v.purpose, amount: Number(v.amount), needed_by: v.needed_by || null });
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Request sent to the finance manager");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>Request funds</DialogTitle>
            <DialogDescription>Approved by the finance manager, then the director; then paid and recorded as an expense.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Project</FieldLabel>
            <Select value={v.project_id} onValueChange={(x) => setV({ ...v, project_id: x })}>
              <SelectTrigger className="w-full">
                <SelectValue />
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
            <FieldLabel htmlFor="purpose">What for</FieldLabel>
            <Textarea id="purpose" rows={2} value={v.purpose} onChange={(e) => setV({ ...v, purpose: e.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="amount">Amount (TZS)</FieldLabel>
              <Input id="amount" type="number" min={0} step="1" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="needed">Needed by</FieldLabel>
              <Input id="needed" type="date" value={v.needed_by} onChange={(e) => setV({ ...v, needed_by: e.target.value })} />
            </Field>
          </div>
          <Field>
            <FieldLabel>Category</FieldLabel>
            <Select value={v.category_id || NONE} onValueChange={(x) => setV({ ...v, category_id: x === NONE ? "" : x })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Choose</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The buttons a request shows to whoever holds its current step. */
export function RequestButtons({ id, status, canFm, canFinal, canPay, accounts }: { id: string; status: string; canFm: boolean; canFinal: boolean; canPay: boolean; accounts: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [pay, setPay] = React.useState(false);
  const [p, setP] = React.useState({ account: accounts[0]?.id ?? "", method: "bank", reference: "" });
  const mine = (status === "submitted" && canFm) || (status === "approved_fm" && canFinal);
  const decide = async (approve: boolean) => {
    const reason = approve ? undefined : window.prompt("Why is it rejected?") ?? "";
    if (!approve && !reason?.trim()) return;
    setBusy(true);
    const res = await decideFundRequest(id, approve, reason);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(approve ? (res.data === "approved" ? "Approved: ready to pay" : "Approved; it goes to the director") : "Rejected");
    router.refresh();
  };
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {mine ? (
        <>
          <Button size="sm" disabled={busy} onClick={() => decide(true)}>
            <Check /> Approve
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(false)}>
            <X /> Reject
          </Button>
        </>
      ) : null}
      {status === "approved" && canPay ? (
        <Button size="sm" onClick={() => setPay(true)}>
          <Banknote /> Pay
        </Button>
      ) : null}
      <Dialog open={pay} onOpenChange={setPay}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pay the request</DialogTitle>
            <DialogDescription>Records the expense (approved) and closes the request.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>From account</FieldLabel>
            <Select value={p.account || NONE} onValueChange={(x) => setP({ ...p, account: x === NONE ? "" : x })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Not set</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Paid by</FieldLabel>
            <Select value={p.method} onValueChange={(x) => setP({ ...p, method: x })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(METHODS).map(([k, l]) => (
                  <SelectItem key={k} value={k}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="pref">Reference</FieldLabel>
            <Input id="pref" value={p.reference} onChange={(e) => setP({ ...p, reference: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPay(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await payFundRequest(id, p.account || null, p.method, p.reference);
                setBusy(false);
                if (!res.ok) return toast.error(res.error);
                toast.success("Paid and recorded as an expense");
                setPay(false);
                router.refresh();
              }}
            >
              Pay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
