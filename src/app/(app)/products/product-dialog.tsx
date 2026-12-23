"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { UNITS } from "@/lib/sales";
import { deleteProduct, saveProduct, type ProductValues } from "./actions";

export type ProductRow = ProductValues & { id: string };
const ANY = "__any__";

export function ProductDialog({ product, projects, canDelete }: { product?: ProductRow; projects: { id: string; code: string; name: string }[]; canDelete?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState<ProductValues>(product ?? { code: "", name: "", description: "", unit: "item", unit_price: 0, currency: "TZS", vat_rate: 18, project_id: null, active: true });

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await saveProduct(product?.id ?? null, v);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(product ? "Saved" : "Added");
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {product ? (
          <Button variant="ghost" size="icon" aria-label={`Change ${product.name}`}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button className="h-10">
            <Plus /> New product or service
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSave} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{product ? product.name : "New product or service"}</DialogTitle>
            <DialogDescription>Picked when making quotations and invoices; price and VAT can still be changed per document.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input id="code" value={v.code ?? ""} onChange={(e) => setV({ ...v, code: e.target.value })} placeholder="FMS-BUS" />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="description">Description on documents</FieldLabel>
            <Textarea id="description" rows={2} value={v.description ?? ""} onChange={(e) => setV({ ...v, description: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field>
              <FieldLabel htmlFor="unit">Unit</FieldLabel>
              <Select value={v.unit} onValueChange={(x) => setV({ ...v, unit: x })}>
                <SelectTrigger id="unit" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="unit_price">Price</FieldLabel>
              <Input id="unit_price" type="number" min={0} step="0.01" value={String(v.unit_price)} onChange={(e) => setV({ ...v, unit_price: e.target.value })} required />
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
              <FieldLabel htmlFor="vat_rate">VAT %</FieldLabel>
              <Input id="vat_rate" type="number" min={0} max={100} step="0.01" value={String(v.vat_rate)} onChange={(e) => setV({ ...v, vat_rate: e.target.value })} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="project">Project</FieldLabel>
            <Select value={v.project_id ?? ANY} onValueChange={(x) => setV({ ...v, project_id: x === ANY ? null : x })}>
              <SelectTrigger id="project" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Any project</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="font-medium">Offered (shown when making documents)</span>
            <Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} />
          </label>
          <DialogFooter className="gap-2">
            {product && canDelete ? (
              <ConfirmDialog
                title={`Delete ${product.name}?`}
                confirmLabel="Delete"
                destructive
                trigger={
                  <Button type="button" variant="ghost" className="mr-auto text-danger">
                    <Trash2 /> Delete
                  </Button>
                }
                onConfirm={async () => {
                  const r = await deleteProduct(product.id);
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  toast.success("Product deleted.");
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
