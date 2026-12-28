"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { StatusChip } from "@/components/patterns/status-chip";
import {
  removePaymentAccount,
  savePaymentAccount,
  setPaymentAccount,
  type PaymentAccountValues,
} from "./actions";

export type PaymentAccount = PaymentAccountValues & {
  id: string;
  name: string;
  kind: "bank" | "mobile_money" | "cash";
  active: boolean;
  is_default: boolean;
};

export const KIND_LABEL: Record<PaymentAccount["kind"], string> = {
  bank: "Bank",
  mobile_money: "Mobile money",
  cash: "Cash",
};

const EMPTY: PaymentAccountValues = {
  name: "",
  kind: "bank",
  account_name: "",
  number: "",
  currency: "TZS",
  active: true,
  is_default: false,
};

/** Add or change a payment account, in a dialog. */
export function PaymentAccountDialog({
  account,
  open,
  onOpenChange,
}: {
  account?: PaymentAccount;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted on each opening, so it starts from the account (or empty). */}
        <AccountForm account={account} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AccountForm({
  account,
  onDone,
}: {
  account?: PaymentAccount;
  onDone: () => void;
}) {
  const router = useRouter();
  const [v, setV] = React.useState<PaymentAccountValues>(
    account
      ? {
          ...EMPTY,
          ...account,
          account_name: account.account_name ?? "",
          number: account.number ?? "",
        }
      : EMPTY,
  );
  const [busy, setBusy] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await savePaymentAccount(account?.id ?? null, v);
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    toast.success("Account saved");
    onDone();
    router.refresh();
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <DialogHeader>
        <DialogTitle>
          {account ? `Edit ${account.name}` : "New payment account"}
        </DialogTitle>
        <DialogDescription>
          Where customers pay MDV: a bank account, a mobile money number or
          cash.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="pa-name">Name</FieldLabel>
          <Input
            id="pa-name"
            className="h-10"
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            placeholder="CRDB Bank, M-Pesa, Cash"
            required
            aria-required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pa-kind">Type</FieldLabel>
          <Select
            value={v.kind}
            onValueChange={(x) =>
              setV({ ...v, kind: x as PaymentAccount["kind"] })
            }
          >
            <SelectTrigger id="pa-kind" className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bank">Bank</SelectItem>
              <SelectItem value="mobile_money">Mobile money</SelectItem>
              <SelectItem value="cash">Cash</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="pa-currency">Currency</FieldLabel>
          <Select
            value={v.currency}
            onValueChange={(x) => setV({ ...v, currency: x as "TZS" | "USD" })}
          >
            <SelectTrigger id="pa-currency" className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TZS">TZS</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="pa-holder">Account name</FieldLabel>
          <Input
            id="pa-holder"
            className="h-10"
            value={v.account_name ?? ""}
            onChange={(e) => setV({ ...v, account_name: e.target.value })}
            placeholder="MDV Vehicle Fleet Co. Ltd"
          />
          <FieldDescription>
            The name the account is registered in.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="pa-number">Account number</FieldLabel>
          <Input
            id="pa-number"
            className="h-10"
            value={v.number ?? ""}
            onChange={(e) => setV({ ...v, number: e.target.value })}
            placeholder={
              v.kind === "mobile_money" ? "Phone or till number" : "0150..."
            }
          />
        </Field>
      </div>
      <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
        <span>
          <span className="block font-medium">Active</span>
          <span className="text-muted-foreground">
            Only active accounts can be chosen when recording a payment.
          </span>
        </span>
        <Switch
          checked={v.active}
          onCheckedChange={(c) =>
            setV({ ...v, active: c, is_default: c ? v.is_default : false })
          }
        />
      </label>
      <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
        <span>
          <span className="block font-medium">Default account</span>
          <span className="text-muted-foreground">
            Chosen already on every new payment. Only one account is the
            default.
          </span>
        </span>
        <Switch
          checked={v.is_default}
          disabled={!v.active}
          onCheckedChange={(c) => setV({ ...v, is_default: c })}
        />
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The add button. */
export function NewPaymentAccount() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button className="h-10" onClick={() => setOpen(true)}>
        <Plus /> New account
      </Button>
      <PaymentAccountDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** The accounts, each with its actions: edit, make default, activate or deactivate, remove. */
export function PaymentAccountsTable({
  rows,
  canEdit,
  canDelete,
}: {
  rows: PaymentAccount[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<PaymentAccount | null>(null);
  const [removing, setRemoving] = React.useState<PaymentAccount | null>(null);
  const [deactivating, setDeactivating] = React.useState<PaymentAccount | null>(
    null,
  );

  async function change(
    a: PaymentAccount,
    c: Partial<Pick<PaymentAccountValues, "active" | "is_default">>,
    done: string,
  ) {
    const res = await setPaymentAccount(a.id, a, c);
    if (!res.ok) return void toast.error(res.error);
    toast.success(done);
    router.refresh();
  }

  if (!rows.length)
    return (
      <p className="text-sm text-muted-foreground">
        No payment accounts yet. Add MDV&apos;s bank accounts, mobile money
        numbers and cash.
      </p>
    );
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <span className="th-text">Name</span>
            </TableHead>
            <TableHead>
              <span className="th-text">Type</span>
            </TableHead>
            <TableHead>
              <span className="th-text">Account name</span>
            </TableHead>
            <TableHead>
              <span className="th-text">Account number</span>
            </TableHead>
            <TableHead>
              <span className="th-text">Status</span>
            </TableHead>
            {canEdit || canDelete ? (
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow
              key={a.id}
              className={canEdit ? "cursor-pointer" : undefined}
              onClick={canEdit ? () => setEditing(a) : undefined}
            >
              <TableCell className="font-medium">
                {a.name}
                {a.is_default ? (
                  <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                    Default
                  </span>
                ) : null}
                <span className="block text-xs font-normal text-muted-foreground">
                  {a.currency}
                </span>
              </TableCell>
              <TableCell>{KIND_LABEL[a.kind]}</TableCell>
              <TableCell>{a.account_name || "-"}</TableCell>
              <TableCell className="tabular-nums">{a.number || "-"}</TableCell>
              <TableCell>
                <StatusChip
                  status={a.active ? "active" : "inactive"}
                  tone={a.active ? "success" : "danger"}
                  label={a.active ? "Active" : "Inactive"}
                />
              </TableCell>
              {canEdit || canDelete ? (
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9"
                        aria-label={`Actions for ${a.name}`}
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canEdit ? (
                        <>
                          <DropdownMenuItem onSelect={() => setEditing(a)}>
                            Edit
                          </DropdownMenuItem>
                          {a.active && !a.is_default ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                change(
                                  a,
                                  { is_default: true },
                                  `${a.name} is the default`,
                                )
                              }
                            >
                              Make default
                            </DropdownMenuItem>
                          ) : null}
                          {a.active ? (
                            <DropdownMenuItem
                              onSelect={() => setDeactivating(a)}
                            >
                              Deactivate
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onSelect={() =>
                                change(
                                  a,
                                  { active: true },
                                  `${a.name} is active`,
                                )
                              }
                            >
                              Activate
                            </DropdownMenuItem>
                          )}
                        </>
                      ) : null}
                      {canDelete ? (
                        <>
                          {canEdit ? <DropdownMenuSeparator /> : null}
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setRemoving(a)}
                          >
                            Remove
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PaymentAccountDialog
        account={editing ?? undefined}
        open={Boolean(editing)}
        onOpenChange={(o) => !o && setEditing(null)}
      />
      <ConfirmDialog
        open={Boolean(deactivating)}
        onOpenChange={(o) => !o && setDeactivating(null)}
        title={`Deactivate ${deactivating?.name ?? "the account"}?`}
        description="It can no longer be chosen for new payments. Payments already recorded keep it. You can activate it again later."
        confirmLabel="Deactivate"
        destructive
        onConfirm={async () => {
          if (deactivating)
            await change(
              deactivating,
              { active: false },
              `${deactivating.name} is inactive`,
            );
          setDeactivating(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? "the account"}?`}
        description="Only an account that has never been used can be removed. An account with payments can only be deactivated."
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (!removing) return;
          const res = await removePaymentAccount(removing.id);
          setRemoving(null);
          if (!res.ok) return void toast.error(res.error);
          toast.success("Account removed");
          router.refresh();
        }}
      />
    </>
  );
}
