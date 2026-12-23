"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReasonDialog } from "@/components/patterns/reason-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { decideExpense, saveExpense, type ExpenseValues } from "@/app/(app)/funds/actions";
import { METHODS, money } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";

const NONE = "__none__";
type Opt = { id: string; name: string };

export function ExpenseDialog({ projects, categories, accounts }: { projects: { id: string; code: string; name: string }[]; categories: Opt[]; accounts: (Opt & { currency: string })[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const empty: ExpenseValues = { project_id: projects[0]?.id ?? "", category_id: null, expense_date: todayISO(), supplier: "", description: "", amount: "", vat_amount: 0, currency: "TZS", fx_rate: 1, method: "bank", account_id: accounts[0]?.id ?? null, reference: "", repeat_monthly: false };
  const [v, setV] = React.useState<ExpenseValues>(empty);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10">
          <Plus /> Record expense
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveExpense(null, v);
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success(res.data.status === "pending_approval" ? "Recorded; it waits for an approver (above the limit)" : "Expense recorded");
            setV(empty);
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>Record expense</DialogTitle>
            <DialogDescription>Money paid out. Above the company limit it waits for the finance manager.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="e-project">Project</FieldLabel>
              <Select value={v.project_id} onValueChange={(x) => setV({ ...v, project_id: x })}>
                <SelectTrigger id="e-project" className="w-full">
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
              <FieldLabel htmlFor="e-cat">Category</FieldLabel>
              <Select value={v.category_id ?? NONE} onValueChange={(x) => setV({ ...v, category_id: x === NONE ? null : x })}>
                <SelectTrigger id="e-cat" className="w-full">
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
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="e-desc">What for</FieldLabel>
              <Input id="e-desc" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-supplier">Paid to</FieldLabel>
              <Input id="e-supplier" value={v.supplier ?? ""} onChange={(e) => setV({ ...v, supplier: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-date">Date</FieldLabel>
              <Input id="e-date" type="date" value={v.expense_date} onChange={(e) => setV({ ...v, expense_date: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-amount">Amount paid (with VAT)</FieldLabel>
              <Input id="e-amount" type="number" min={0} step="0.01" value={String(v.amount)} onChange={(e) => setV({ ...v, amount: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-vat">Of which VAT</FieldLabel>
              <Input id="e-vat" type="number" min={0} step="0.01" value={String(v.vat_amount)} onChange={(e) => setV({ ...v, vat_amount: e.target.value })} />
              <FieldDescription>From the supplier&apos;s receipt (input VAT).</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="e-cur">Currency</FieldLabel>
              <Select value={v.currency} onValueChange={(x) => setV({ ...v, currency: x as "TZS" | "USD", fx_rate: x === "TZS" ? 1 : v.fx_rate })}>
                <SelectTrigger id="e-cur" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TZS">TZS</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {v.currency !== "TZS" ? (
              <Field>
                <FieldLabel htmlFor="e-fx">Rate (TZS for 1 {v.currency})</FieldLabel>
                <Input id="e-fx" type="number" min={0} step="0.0001" value={String(v.fx_rate)} onChange={(e) => setV({ ...v, fx_rate: e.target.value })} />
              </Field>
            ) : (
              <div />
            )}
            <Field>
              <FieldLabel htmlFor="e-method">Paid by</FieldLabel>
              <Select value={v.method} onValueChange={(x) => setV({ ...v, method: x })}>
                <SelectTrigger id="e-method" className="w-full">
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
              <FieldLabel htmlFor="e-acc">From account</FieldLabel>
              <Select value={v.account_id ?? NONE} onValueChange={(x) => setV({ ...v, account_id: x === NONE ? null : x })}>
                <SelectTrigger id="e-acc" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not set</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="e-ref">Reference</FieldLabel>
              <Input id="e-ref" value={v.reference ?? ""} onChange={(e) => setV({ ...v, reference: e.target.value })} placeholder="Receipt or transaction number" />
            </Field>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
            <span>
              <span className="font-medium">Repeat every month</span>
              <span className="block text-xs text-muted-foreground">Server rent, SMS bundles: a copy is made on the same day each month.</span>
            </span>
            <Switch checked={v.repeat_monthly} onCheckedChange={(c) => setV({ ...v, repeat_monthly: c })} />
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

/** Expenses waiting for approval (above the limit), with Approve and Reject for approvers. */
export function PendingExpenses({ rows, canApprove }: { rows: { id: string; expense_date: string; description: string; supplier: string | null; amount: number; currency: string; project: string; created_by_name: string }[]; canApprove: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!rows.length) return null;
  return (
    <section className="space-y-2 rounded-xl border border-warning/40 bg-warning-bg/40 p-4">
      <h2 className="font-semibold">Waiting for approval</h2>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
          <div>
            <p className="font-medium">
              {r.description} · {money(r.amount, r.currency)}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDate(r.expense_date)} · {r.project} · {r.supplier ?? "No supplier"} · recorded by {r.created_by_name}
            </p>
          </div>
          {canApprove ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy === r.id}
                onClick={async () => {
                  setBusy(r.id);
                  const res = await decideExpense(r.id, true);
                  setBusy(null);
                  if (!res.ok) return toast.error(res.error);
                  toast.success("Approved");
                  router.refresh();
                }}
              >
                <Check /> Approve
              </Button>
              <ReasonDialog
                title="Reject this expense?"
                label="Why is it rejected?"
                confirmLabel="Reject expense"
                trigger={
                  <Button size="sm" variant="outline" disabled={busy === r.id}>
                    <X /> Reject
                  </Button>
                }
                onConfirm={async (reason) => {
                  setBusy(r.id);
                  const res = await decideExpense(r.id, false, reason);
                  setBusy(null);
                  if (!res.ok) {
                    toast.error(res.error);
                    return false;
                  }
                  toast.success("Expense rejected.");
                  router.refresh();
                }}
              />
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}
