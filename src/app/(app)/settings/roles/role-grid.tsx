"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_LABELS, ACTIONS, SCOPE_LABELS, SCOPES, type GrantScope, type PermissionAction } from "@/lib/permissions";
import { saveRoleGrants } from "./actions";

export type GridResource = { key: string; name: string; depth: number };
type Row = { actions: PermissionAction[]; scope: GrantScope };

/** One role's permissions: a row per menu page, a tick per action, and whose records. */
export function RoleGrid({ roleId, resources, initial, canEdit }: { roleId: string; resources: GridResource[]; initial: Record<string, Row>; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = React.useState<Record<string, Row>>(initial);
  const [busy, setBusy] = React.useState(false);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  const row = (k: string): Row => rows[k] ?? { actions: [], scope: "all" };
  // Ticking any action also ticks View; untick View and the page has no access at all.
  const toggle = (k: string, a: PermissionAction, on: boolean) =>
    setRows((s) => {
      const r = s[k] ?? { actions: [], scope: "all" as GrantScope };
      const actions: PermissionAction[] = on ? [...new Set<PermissionAction>([...r.actions, a, "view"])] : a === "view" ? [] : r.actions.filter((x) => x !== a);
      return { ...s, [k]: { ...r, actions } };
    });

  async function onSave() {
    setBusy(true);
    const res = await saveRoleGrants(
      roleId,
      resources.map((r) => ({ resource_key: r.key, ...row(r.key) })),
    );
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Permissions saved");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-48">Page</TableHead>
              {ACTIONS.map((a) => (
                <TableHead key={a} className="text-center">
                  {ACTION_LABELS[a]}
                </TableHead>
              ))}
              <TableHead className="min-w-44">Whose records</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resources.map((res) => {
              const r = row(res.key);
              return (
                <TableRow key={res.key}>
                  <TableCell className={res.depth ? "pl-8" : "font-medium"}>{res.name}</TableCell>
                  {ACTIONS.map((a) => (
                    <TableCell key={a} className="text-center">
                      <Checkbox aria-label={`${ACTION_LABELS[a]} ${res.name}`} checked={r.actions.includes(a)} disabled={!canEdit} onCheckedChange={(c) => toggle(res.key, a, c === true)} />
                    </TableCell>
                  ))}
                  <TableCell>
                    <Select value={r.scope} disabled={!canEdit || r.actions.length === 0} onValueChange={(v) => setRows((s) => ({ ...s, [res.key]: { ...row(res.key), scope: v as GrantScope } }))}>
                      <SelectTrigger className="h-9 w-full" aria-label={`Whose records: ${res.name}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCOPES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {SCOPE_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">A page with nothing ticked follows the group above it (for example Settings). Ticking any action also ticks View.</p>
      {canEdit ? (
        <div className="flex justify-end">
          <Button onClick={onSave} disabled={!dirty || busy} className="h-10">
            Save permissions
          </Button>
        </div>
      ) : null}
    </div>
  );
}
