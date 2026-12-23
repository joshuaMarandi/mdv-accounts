"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LogoField } from "@/components/patterns/logo-field";
import { removeProjectLogo, saveProject, uploadProjectLogo } from "./actions";

export type ProjectRow = { id: string; code: string; name: string; description: string | null; lead_id: string | null; active: boolean; is_default: boolean; logo_url: string | null; members: string[] };
export type Person = { id: string; full_name: string };

const NONE = "__none__";

/** Add or change a project: code, name, logo, lead, who works on it, active. */
export function ProjectDialog({ project, people }: { project?: ProjectRow; people: Person[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [v, setV] = React.useState({
    code: project?.code ?? "",
    name: project?.name ?? "",
    description: project?.description ?? "",
    lead_id: project?.lead_id ?? null,
    active: project?.active ?? true,
    members: project?.members ?? [],
  });

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await saveProject(project?.id ?? null, v);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(project ? "Project saved" : "Project added");
    setOpen(false);
    router.refresh();
  }

  const toggle = (id: string, on: boolean) => setV((s) => ({ ...s, members: on ? [...s.members, id] : s.members.filter((m) => m !== id) }));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {project ? (
          <Button variant="ghost" size="icon" aria-label={`Change ${project.name}`}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button className="h-10">
            <Plus /> New project
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSave} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{project ? `Change ${project.name}` : "New project"}</DialogTitle>
            <DialogDescription>Every document, payment and expense belongs to one project.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input id="code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} required maxLength={12} placeholder="FMS" />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required />
            </Field>
          </div>
          {project ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Logo</legend>
              <LogoField
                logoUrl={project.logo_url}
                canEdit
                alt={`${project.name} logo`}
                upload={(form) => uploadProjectLogo(project.id, form)}
                remove={() => removeProjectLogo(project.id)}
                removeDescription="This project's documents and emails will use the company logo again."
                hint="Optional. Printed on this project's quotations, proforma invoices and invoices, and shown in their emails, in place of the company logo."
              />
            </fieldset>
          ) : (
            <p className="text-xs text-muted-foreground">You can add a logo for this project after saving it.</p>
          )}
          <Field>
            <FieldLabel htmlFor="description">What it covers</FieldLabel>
            <Textarea id="description" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} rows={2} />
          </Field>
          <Field>
            <FieldLabel htmlFor="lead">Project lead</FieldLabel>
            <Select value={v.lead_id ?? NONE} onValueChange={(x) => setV({ ...v, lead_id: x === NONE ? null : x })}>
              <SelectTrigger id="lead" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No lead yet</SelectItem>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>The lead sees this project&apos;s money even when their role is limited to their projects.</FieldDescription>
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who works on it</legend>
            <div className="grid max-h-44 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
              {people.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={v.members.includes(p.id)} onCheckedChange={(c) => toggle(p.id, c === true)} />
                  {p.full_name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
            <span>
              <span className="font-medium">Active</span>
              <span className="block text-muted-foreground">Inactive projects keep their records but take no new ones.</span>
            </span>
            <Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} disabled={project?.is_default} />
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
