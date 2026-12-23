"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchSelect, type SearchOption } from "@/components/patterns/search-select";
import { money } from "@/lib/sales";
import { todayISO } from "@/lib/utils";
import { cancelSubscription, changeSubscription, deletePackage, resumeSubscription, savePackage, startSubscription } from "@/app/(app)/subscriptions/actions";

export type PackageRow = {
  id: string;
  project_id: string;
  code: string | null;
  name: string;
  description: string | null;
  currency: string;
  price_month: number;
  price_quarter: number | null;
  price_year: number | null;
  units_included: number;
  unit_name: string;
  extra_unit_price_month: number;
  vat_rate: number;
  trial_days: number;
  active: boolean;
  source_app: string | null;
};
type Project = { id: string; code: string; name: string };

const list = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Price of one period before VAT: the package plus units above what it includes. */
export type Cycle = "monthly" | "quarterly" | "yearly";
export const CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 };
export const CYCLE_LABEL: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };
const PERIOD_WORD: Record<string, string> = { monthly: "month", quarterly: "quarter", yearly: "year" };

export function periodPrice(p: Pick<PackageRow, "price_month" | "price_quarter" | "price_year" | "units_included" | "extra_unit_price_month">, cycle: string, quantity: number) {
  const months = CYCLE_MONTHS[cycle] ?? 1;
  const base = cycle === "yearly" ? Number(p.price_year ?? Number(p.price_month) * 12) : cycle === "quarterly" ? Number(p.price_quarter ?? Number(p.price_month) * 3) : Number(p.price_month);
  return base + Math.max(quantity - p.units_included, 0) * Number(p.extra_unit_price_month) * months;
}

export function PackageDialog({ pkg, projects, canDelete }: { pkg?: PackageRow; projects: Project[]; canDelete?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const init = () => ({
    project_id: pkg?.project_id ?? projects.find((p) => p.code === "FMS")?.id ?? projects[0]?.id ?? "",
    code: pkg?.code ?? "",
    name: pkg?.name ?? "",
    description: pkg?.description ?? "",
    currency: (pkg?.currency ?? "TZS") as "TZS" | "USD",
    price_month: String(pkg?.price_month ?? ""),
    price_quarter: pkg?.price_quarter == null ? "" : String(pkg.price_quarter),
    price_year: pkg?.price_year == null ? "" : String(pkg.price_year),
    units_included: String(pkg?.units_included ?? 0),
    unit_name: pkg?.unit_name ?? "vehicle",
    extra_unit_price_month: String(pkg?.extra_unit_price_month ?? 0),
    vat_rate: String(pkg?.vat_rate ?? 18),
    trial_days: String(pkg?.trial_days ?? 0),
    active: pkg?.active ?? true,
  });
  const [v, setV] = React.useState(init);
  const set = (k: keyof ReturnType<typeof init>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setV(init());
      }}
    >
      <DialogTrigger asChild>
        {pkg ? (
          <Button variant="ghost" size="icon" aria-label={`Edit ${pkg.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button className="h-10">
            <Plus /> New package
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await savePackage(pkg?.id ?? null, v);
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Package saved");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>{pkg ? `Edit ${pkg.name}` : "New package"}</DialogTitle>
            <DialogDescription>Prices are before VAT. A new price is used from the next invoice; invoices already sent keep theirs.</DialogDescription>
          </DialogHeader>
          {pkg?.source_app ? <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">This package comes from {pkg.source_app.toUpperCase()}; the app may change it again through the API.</p> : null}
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field>
              <FieldLabel htmlFor="pk-name">Name</FieldLabel>
              <Input id="pk-name" value={v.name} onChange={set("name")} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-code">Code</FieldLabel>
              <Input id="pk-code" value={v.code} onChange={set("code")} />
            </Field>
          </div>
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Currency</FieldLabel>
              <Select value={v.currency} onValueChange={(x) => setV({ ...v, currency: x as "TZS" | "USD" })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TZS">TZS</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-pm">Price a month</FieldLabel>
              <Input id="pk-pm" type="number" min={0} step="any" value={v.price_month} onChange={set("price_month")} required />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="pk-pq">Price a quarter</FieldLabel>
              <Input id="pk-pq" type="number" min={0} step="any" value={v.price_quarter} onChange={set("price_quarter")} placeholder="3 months" />
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-py">Price a year</FieldLabel>
              <Input id="pk-py" type="number" min={0} step="any" value={v.price_year} onChange={set("price_year")} placeholder="12 months" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="pk-ui">Included</FieldLabel>
              <Input id="pk-ui" type="number" min={0} value={v.units_included} onChange={set("units_included")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-un">Unit</FieldLabel>
              <Input id="pk-un" value={v.unit_name} onChange={set("unit_name")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-ex">Extra unit a month</FieldLabel>
              <Input id="pk-ex" type="number" min={0} step="any" value={v.extra_unit_price_month} onChange={set("extra_unit_price_month")} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="pk-vat">VAT %</FieldLabel>
              <Input id="pk-vat" type="number" min={0} max={100} step="any" value={v.vat_rate} onChange={set("vat_rate")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pk-tr">Free trial (days)</FieldLabel>
              <Input id="pk-tr" type="number" min={0} max={365} value={v.trial_days} onChange={set("trial_days")} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="pk-desc">Description</FieldLabel>
            <Textarea id="pk-desc" rows={2} value={v.description} onChange={set("description")} />
          </Field>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="font-medium">Offered (new subscriptions may use it)</span>
            <Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} />
          </label>
          <DialogFooter className="gap-2">
            {pkg && canDelete ? (
              <ConfirmDialog
                title={`Delete ${pkg.name}?`}
                confirmLabel="Delete package"
                destructive
                trigger={
                  <Button type="button" variant="ghost" className="mr-auto text-danger">
                    Delete
                  </Button>
                }
                onConfirm={async () => {
                  const r = await deletePackage(pkg.id);
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  toast.success("Package deleted.");
                  setOpen(false);
                  router.refresh();
                }}
              />
            ) : null}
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

function CycleSelect({ value, onChange }: { value: Cycle; onChange: (v: Cycle) => void }) {
  return (
    <Select value={value} onValueChange={(x) => onChange(x as Cycle)}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="monthly">Monthly</SelectItem>
        <SelectItem value="quarterly">Quarterly</SelectItem>
        <SelectItem value="yearly">Yearly</SelectItem>
      </SelectContent>
    </Select>
  );
}

function PriceLine({ pkg, cycle, quantity }: { pkg: PackageRow | undefined; cycle: string; quantity: number }) {
  if (!pkg) return null;
  const net = periodPrice(pkg, cycle, quantity);
  return (
    <p className="rounded-lg bg-muted p-3 text-sm">
      Each {PERIOD_WORD[cycle] ?? "month"}: <strong className="tabular-nums">{money(net, pkg.currency)}</strong> before VAT, <span className="tabular-nums">{money(net * (1 + Number(pkg.vat_rate) / 100), pkg.currency)}</span> with VAT
      {pkg.units_included ? ` (${pkg.units_included} ${pkg.unit_name}s included)` : ""}.
    </p>
  );
}

/** Starts a subscription by hand (apps start theirs through the API). */
export function StartSubscriptionDialog({ customers, packages }: { customers: (SearchOption & { email?: string | null })[]; packages: PackageRow[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const blankState = () => ({ customer_id: "", package_id: packages[0]?.id ?? "", cycle: "monthly" as Cycle, quantity: "1", start_date: todayISO(), trial: true, emails: "", phones: "", auto_invoice: true, notes: "" });
  const [v, setV] = React.useState(blankState);
  const pkg = packages.find((p) => p.id === v.package_id);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setV(blankState());
      }}
    >
      <DialogTrigger asChild>
        <Button className="h-10" disabled={!packages.length} title={packages.length ? undefined : "Make a package first"}>
          <Plus /> New subscription
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await startSubscription({
              customer_id: v.customer_id,
              package_id: v.package_id,
              cycle: v.cycle,
              quantity: Number(v.quantity),
              start_date: v.start_date,
              trial: v.trial,
              billing_emails: list(v.emails),
              billing_phones: list(v.phones),
              auto_invoice: v.auto_invoice,
              notes: v.notes,
            });
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Subscription started. The first invoice goes out with the next billing run.");
            setOpen(false);
            router.push(`/subscriptions/${res.data.id}`);
          }}
        >
          <DialogHeader>
            <DialogTitle>New subscription</DialogTitle>
            <DialogDescription>Invoices are made and sent by themselves each period, a week before it starts.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Customer</FieldLabel>
            <SearchSelect value={v.customer_id} onChange={(x) => setV({ ...v, customer_id: x })} options={customers} placeholder="Choose the customer" allowClear={false} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field>
              <FieldLabel>Package</FieldLabel>
              <Select value={v.package_id} onValueChange={(x) => setV({ ...v, package_id: x })}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {packages.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="st-q">{pkg ? `${pkg.unit_name[0].toUpperCase()}${pkg.unit_name.slice(1)}s` : "Quantity"}</FieldLabel>
              <Input id="st-q" type="number" min={0} value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Billing</FieldLabel>
              <CycleSelect value={v.cycle} onChange={(c) => setV({ ...v, cycle: c })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="st-d">Starts</FieldLabel>
              <Input id="st-d" type="date" value={v.start_date} onChange={(e) => setV({ ...v, start_date: e.target.value })} required />
            </Field>
          </div>
          <PriceLine pkg={pkg} cycle={v.cycle} quantity={Number(v.quantity) || 0} />
          {pkg?.trial_days ? (
            <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span className="font-medium">Free trial of {pkg.trial_days} days first</span>
              <Switch checked={v.trial} onCheckedChange={(c) => setV({ ...v, trial: c })} />
            </label>
          ) : null}
          <Field>
            <FieldLabel htmlFor="st-e">Send invoices to</FieldLabel>
            <Input id="st-e" value={v.emails} onChange={(e) => setV({ ...v, emails: e.target.value })} placeholder={customers.find((c) => c.value === v.customer_id)?.email ?? "billing@customer.co.tz"} />
            <FieldDescription>Emails, separated by commas. Empty: the customer&apos;s email.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="st-p">SMS to</FieldLabel>
            <Input id="st-p" value={v.phones} onChange={(e) => setV({ ...v, phones: e.target.value })} placeholder="0712 345 678" />
          </Field>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="font-medium">Invoice automatically</span>
            <Switch checked={v.auto_invoice} onCheckedChange={(c) => setV({ ...v, auto_invoice: c })} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !v.customer_id}>
              Start
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type SubLite = { id: string; package_id: string; quantity: number; cycle: Cycle; auto_invoice: boolean; billing_emails: string[]; billing_phones: string[]; notes: string | null; status: string; cancel_at_period_end: boolean };

/** Change package, quantity or cycle; cancel; resume. */
export function SubscriptionActions({ sub, packages, canEdit }: { sub: SubLite; packages: PackageRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const init = () => ({ package_id: sub.package_id, quantity: String(sub.quantity), cycle: sub.cycle, prorate: true, auto_invoice: sub.auto_invoice, emails: sub.billing_emails.join(", "), phones: sub.billing_phones.join(", "), notes: sub.notes ?? "" });
  const [v, setV] = React.useState(init);
  if (!canEdit) return null;
  const pkg = packages.find((p) => p.id === v.package_id);
  const cancelled = sub.status === "cancelled";
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return toast.error(r.error ?? "Could not do that");
    toast.success(done);
    router.refresh();
  };
  return (
    <>
      {!cancelled ? (
        <Dialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (o) setV(init());
          }}
        >
          <DialogTrigger asChild>
            <Button className="h-10">
              <Pencil /> Change
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const res = await changeSubscription(sub.id, { package_id: v.package_id, quantity: Number(v.quantity), cycle: v.cycle, prorate: v.prorate, auto_invoice: v.auto_invoice, billing_emails: list(v.emails), billing_phones: list(v.phones), notes: v.notes });
                setBusy(false);
                if (!res.ok) return toast.error(res.error);
                const p = Number(res.data.proration ?? 0);
                toast.success(p > 0 ? "Changed. An invoice for the rest of the period was sent." : p < 0 ? "Changed. A credit note for the rest of the period was made." : "Changed from the next period.");
                setOpen(false);
                router.refresh();
              }}
            >
              <DialogHeader>
                <DialogTitle>Change the subscription</DialogTitle>
                <DialogDescription>In the middle of a period: more expensive gives an invoice for the days left, cheaper a credit note.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <Field>
                  <FieldLabel>Package</FieldLabel>
                  <Select value={v.package_id} onValueChange={(x) => setV({ ...v, package_id: x })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {packages.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="ch-q">Quantity</FieldLabel>
                  <Input id="ch-q" type="number" min={0} value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />
                </Field>
              </div>
              <Field>
                <FieldLabel>Billing</FieldLabel>
                <CycleSelect value={v.cycle} onChange={(c) => setV({ ...v, cycle: c })} />
                {v.cycle !== sub.cycle ? <FieldDescription>A new cycle starts with the next invoice (no proration).</FieldDescription> : null}
              </Field>
              <PriceLine pkg={pkg} cycle={v.cycle} quantity={Number(v.quantity) || 0} />
              <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
                <span className="font-medium">Charge or credit the rest of this period</span>
                <Switch checked={v.prorate} onCheckedChange={(c) => setV({ ...v, prorate: c })} />
              </label>
              <Field>
                <FieldLabel htmlFor="ch-e">Send invoices to</FieldLabel>
                <Input id="ch-e" value={v.emails} onChange={(e) => setV({ ...v, emails: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="ch-p">SMS to</FieldLabel>
                <Input id="ch-p" value={v.phones} onChange={(e) => setV({ ...v, phones: e.target.value })} />
              </Field>
              <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
                <span className="font-medium">Invoice automatically</span>
                <Switch checked={v.auto_invoice} onCheckedChange={(c) => setV({ ...v, auto_invoice: c })} />
              </label>
              <Field>
                <FieldLabel htmlFor="ch-n">Notes</FieldLabel>
                <Textarea id="ch-n" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  Save the change
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
      {cancelled || sub.cancel_at_period_end ? (
        <Button variant="outline" className="h-10" disabled={busy} onClick={() => act(() => resumeSubscription(sub.id), "Subscription resumed")}>
          Resume
        </Button>
      ) : (
        <>
          <ConfirmDialog
            title="Cancel at the end of the period?"
            description="No more invoices after it."
            confirmLabel="Cancel at period end"
            destructive
            trigger={
              <Button variant="outline" className="h-10" disabled={busy}>
                Cancel at period end
              </Button>
            }
            onConfirm={async () => {
              await act(() => cancelSubscription(sub.id, true), "It ends with this period");
            }}
          />
          <ConfirmDialog
            title="Cancel now?"
            description="Invoices already sent stay as they are."
            confirmLabel="Cancel now"
            destructive
            trigger={
              <Button variant="ghost" className="h-10 text-danger" disabled={busy}>
                Cancel now
              </Button>
            }
            onConfirm={async () => {
              await act(() => cancelSubscription(sub.id, false), "Subscription cancelled");
            }}
          />
        </>
      )}
    </>
  );
}
