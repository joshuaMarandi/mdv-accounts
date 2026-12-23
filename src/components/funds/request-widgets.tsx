"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { decideFundRequest, payFundRequest, saveFundRequest } from "@/app/(app)/funds/actions";
import { METHODS, money } from "@/lib/sales";
import { ReasonDialog } from "@/components/patterns/reason-dialog";

export type ProjectBalance = { project_id: string; code: string; name: string; available: number };

const NONE = "__none__";

export function NewRequestDialog({ projects, categories, balances }: { projects: { id: string; code: string; name: string }[]; categories: { id: string; name: string }[]; balances: ProjectBalance[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState({ project_id: projects[0]?.id ?? "", category_id: "", purpose: "", amount: "", needed_by: "", source_project_id: "" });
  const bal = new Map(balances.map((b) => [b.project_id, Number(b.available)]));
  const available = bal.get(v.project_id) ?? 0;
  const amount = Number(v.amount) || 0;
  const short = amount > available;
  const shortfall = Math.max(amount - Math.max(available, 0), 0);
  const sources = balances.filter((b) => b.project_id !== v.project_id);
  const source = sources.find((b) => b.project_id === v.source_project_id);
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
            if (short && !v.source_project_id) return toast.error("Choose the project to take the rest from.");
            if (short && source && Number(source.available) < shortfall) return toast.error(`${source.code} holds ${money(source.available)}; it needs ${money(shortfall)}.`);
            setBusy(true);
            const res = await saveFundRequest({ project_id: v.project_id, category_id: v.category_id || null, purpose: v.purpose, amount, needed_by: v.needed_by || null, source_project_id: short ? v.source_project_id : null });
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success(res.data === "awaiting_ceo" ? "Request sent to the CEO for approval." : "Request sent to the finance manager.");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>Request funds</DialogTitle>
            <DialogDescription>Approved by the finance manager, then the director; then paid and recorded as an expense. When the project does not hold enough, the CEO approves taking the rest from another project.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Project</FieldLabel>
            <Select value={v.project_id} onValueChange={(x) => setV({ ...v, project_id: x, source_project_id: "" })}>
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
            <FieldDescription>Available now: <span className={available <= 0 ? "font-medium text-danger tabular-nums" : "font-medium tabular-nums"}>{money(available)}</span></FieldDescription>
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
          {short ? (
            <div className="space-y-3 rounded-lg border border-warning/40 bg-warning-bg p-3">
              <p className="text-sm text-warning">
                The project holds {money(available)}, {money(shortfall)} short. Choose the project to take it from; the request then goes to the CEO, and the money moves only when the CEO approves.
              </p>
              <Field>
                <FieldLabel>Take the rest from</FieldLabel>
                <Select value={v.source_project_id || NONE} onValueChange={(x) => setV({ ...v, source_project_id: x === NONE ? "" : x })}>
                  <SelectTrigger className="w-full bg-card" aria-required>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Choose a project</SelectItem>
                    {sources.map((b) => (
                      <SelectItem key={b.project_id} value={b.project_id} disabled={Number(b.available) < shortfall}>
                        {b.code} · {b.name} ({money(b.available)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          ) : null}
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
            <Button type="submit" disabled={busy || (short && !v.source_project_id)}>
              {busy ? "Saving..." : short ? "Send to the CEO" : "Send request"}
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
  const mine = (status === "submitted" && canFm) || ((status === "approved_fm" || status === "awaiting_ceo") && canFinal);
  const decide = async (approve: boolean, reason?: string) => {
    setBusy(true);
    const res = await decideFundRequest(id, approve, reason);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    toast.success(
      approve ? (res.data === "approved" ? (status === "awaiting_ceo" ? "Approved. The funds moved between the projects; ready to pay." : "Approved: ready to pay.") : "Approved; it goes to the director.") : status === "awaiting_ceo" ? "Rejected. No money moved." : "Rejected.",
    );
    router.refresh();
    return true;
  };
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {mine ? (
        <>
          <Button size="sm" disabled={busy} onClick={() => decide(true)}>
            <Check /> Approve
          </Button>
          <ReasonDialog
            title="Reject this request?"
            description={status === "awaiting_ceo" ? "No money moves between the projects." : undefined}
            label="Why is it rejected?"
            confirmLabel="Reject request"
            trigger={
              <Button size="sm" variant="outline" disabled={busy}>
                <X /> Reject
              </Button>
            }
            onConfirm={(reason) => decide(false, reason)}
          />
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
                toast.success("Paid and recorded as an expense.");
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
