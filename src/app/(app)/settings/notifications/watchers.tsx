"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { addWatcher, removeWatcher } from "./actions";

export type Watcher = { id: string; kind: "user" | "role"; name: string; detail: string };
type Option = { id: string; name: string; detail?: string };

/** The add button (a dialog): a user, or a role (everyone who has it). */
export function AddWatcherDialog({ users, roles }: { users: Option[]; roles: Option[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<"user" | "role">("user");
  const [id, setId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const list = kind === "user" ? users : roles;

  async function save() {
    if (!id) return toast.error(kind === "user" ? "Choose the user." : "Choose the role.");
    setBusy(true);
    const res = await addWatcher(kind, id);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success("Done");
    setOpen(false);
    setId("");
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-10">
          <Plus /> Add
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add who is told</DialogTitle>
          <DialogDescription>They get an email when a customer accepts or rejects a quotation, or confirms an invoice was received.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="kind">Add a</FieldLabel>
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v as "user" | "role");
              setId("");
            }}
          >
            <SelectTrigger id="kind" className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="user">User</SelectItem>
              <SelectItem value="role">Role (everyone who has it)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="who">{kind === "user" ? "User" : "Role"}</FieldLabel>
          <Select value={id} onValueChange={setId}>
            <SelectTrigger id="who" className="h-10 w-full" aria-required>
              <SelectValue placeholder={kind === "user" ? "Choose the user" : "Choose the role"} />
            </SelectTrigger>
            <SelectContent>
              {list.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                  {o.detail ? <span className="text-muted-foreground"> · {o.detail}</span> : null}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button disabled={busy || !id} onClick={save}>
            {busy ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The list, with a remove button (confirmed) on each row. */
export function WatchersTable({ rows, canEdit }: { rows: Watcher[]; canEdit: boolean }) {
  const router = useRouter();
  if (!rows.length) return <p className="text-sm text-muted-foreground">No one else yet. Only the person who made the document is told.</p>;
  return (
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
            <span className="th-text">Who gets the email</span>
          </TableHead>
          {canEdit ? (
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((w) => (
          <TableRow key={w.id}>
            <TableCell className="font-medium">{w.name}</TableCell>
            <TableCell>{w.kind === "user" ? "User" : "Role"}</TableCell>
            <TableCell className="text-muted-foreground">{w.detail || "-"}</TableCell>
            {canEdit ? (
              <TableCell>
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove ${w.name}`}>
                      <Trash2 className="size-4" />
                    </Button>
                  }
                  title={`Remove ${w.name}?`}
                  description="They will no longer be emailed about customer responses (unless they made the document)."
                  confirmLabel="Remove"
                  destructive
                  onConfirm={async () => {
                    const res = await removeWatcher(w.id);
                    if (!res.ok) return void toast.error(res.error);
                    toast.success("Done");
                    router.refresh();
                  }}
                />
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
