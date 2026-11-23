"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveBudget } from "@/app/(app)/funds/actions";

const WHOLE = "__whole__";

/** Sets a project's budget for a year, whole or for one category (setting it again changes it). */
export function BudgetDialog({ year, projects, categories }: { year: number; projects: { id: string; code: string; name: string }[]; categories: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState({ project_id: projects[0]?.id ?? "", category_id: WHOLE, amount: "", notes: "" });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10">
          <Plus /> Set a budget
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await saveBudget({ project_id: v.project_id, year, category_id: v.category_id === WHOLE ? null : v.category_id, amount: Number(v.amount), notes: v.notes });
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Budget saved");
            setOpen(false);
            router.refresh();
          }}
        >
          <DialogHeader>
            <DialogTitle>Budget for {year}</DialogTitle>
            <DialogDescription>For the whole project, or for one category. Setting it again changes it.</DialogDescription>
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
            <FieldLabel>Category</FieldLabel>
            <Select value={v.category_id} onValueChange={(x) => setV({ ...v, category_id: x })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE}>Whole project</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="b-amount">Amount for the year (TZS)</FieldLabel>
            <Input id="b-amount" type="number" min={0} step="1000" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} required />
          </Field>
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
