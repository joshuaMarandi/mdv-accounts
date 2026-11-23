"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { inviteUser, setUserActive, setUserRoles } from "./actions";

export type RoleOption = { id: string; name: string; description: string | null };

function RolePicker({ roles, value, onChange }: { roles: RoleOption[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Roles</legend>
      <div className="space-y-2 rounded-lg border p-3">
        {roles.map((r) => (
          <label key={r.id} className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={value.includes(r.id)} onCheckedChange={(c) => onChange(c === true ? [...value, r.id] : value.filter((x) => x !== r.id))} />
            <span>
              <span className="font-medium">{r.name}</span>
              {r.description ? <span className="block text-xs text-muted-foreground">{r.description}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function InviteUserDialog({ roles }: { roles: RoleOption[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const empty = { full_name: "", email: "", job_title: "", phone: "", roles: [] as string[] };
  const [v, setV] = React.useState(empty);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await inviteUser(v);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    if (res.data.emailed) toast.success(`Invitation sent to ${v.email}`);
    else toast.warning("The account is made, but the email could not be sent. Check the email settings, then use “Forgot your password?” for them.");
    setV(empty);
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10">
          <UserPlus /> Invite a user
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Invite a user</DialogTitle>
            <DialogDescription>They get an email with a link to choose their password.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="full_name">Full name</FieldLabel>
              <Input id="full_name" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} required />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="job_title">Position</FieldLabel>
              <Input id="job_title" value={v.job_title} onChange={(e) => setV({ ...v, job_title: e.target.value })} placeholder="Accountant" />
            </Field>
            <Field>
              <FieldLabel htmlFor="phone">Phone</FieldLabel>
              <Input id="phone" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} placeholder="+255…" />
            </Field>
          </div>
          <RolePicker roles={roles} value={v.roles} onChange={(r) => setV({ ...v, roles: r })} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Send the invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditUserDialog({ user, roles, isSelf }: { user: { id: string; full_name: string; is_active: boolean; roles: string[] }; roles: RoleOption[]; isSelf: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [picked, setPicked] = React.useState(user.roles);
  const [active, setActive] = React.useState(user.is_active);

  async function onSave() {
    setBusy(true);
    if (active !== user.is_active) {
      const r = await setUserActive(user.id, active);
      if (!r.ok) {
        setBusy(false);
        toast.error(r.error);
        return;
      }
    }
    const res = await setUserRoles(user.id, picked);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`${user.full_name} saved`);
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Change ${user.full_name}`}>
          <Pencil className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{user.full_name}</DialogTitle>
          <DialogDescription>Roles decide what they can see and do.</DialogDescription>
        </DialogHeader>
        <RolePicker roles={roles} value={picked} onChange={setPicked} />
        <label className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
          <span>
            <span className="font-medium">Account on</span>
            <span className="block text-muted-foreground">Off: they can no longer sign in. Their records stay.</span>
          </span>
          <Switch checked={active} onCheckedChange={setActive} disabled={isSelf} />
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave} disabled={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
