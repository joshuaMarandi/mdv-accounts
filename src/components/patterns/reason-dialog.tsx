"use client";

import * as React from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";

/** Reject (or any other action) that needs a written reason. The confirm button stays off until one is typed. */
export function ReasonDialog({
  trigger,
  title,
  description,
  label = "Reason",
  confirmLabel = "Reject",
  destructive = true,
  required = true,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  label?: string;
  confirmLabel?: string;
  destructive?: boolean;
  required?: boolean;
  /** Return false to keep the dialog open (for example when the server refused). */
  onConfirm: (reason: string) => unknown | Promise<unknown>;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();
  const missing = required && !reason.trim();

  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setReason("");
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (missing) return;
            setBusy(true);
            try {
              const r = await onConfirm(reason.trim());
              if (r !== false) {
                setOpen(false);
                setReason("");
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
          </AlertDialogHeader>
          <Field>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Textarea id={id} rows={3} value={reason} maxLength={1000} aria-required={required} onChange={(e) => setReason(e.target.value)} autoFocus />
          </Field>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">{t("common.cancel")}</AlertDialogCancel>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy || missing}>
              {busy ? t("common.saving") : confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
