"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { respondToQuotation } from "./actions";

/** Accept, or reject with a reason (required). */
export function RespondForm({ token, initial, defaultName = "" }: { token: string; initial: "accept" | "reject" | null; defaultName?: string }) {
  const router = useRouter();
  const [choice, setChoice] = React.useState<"accept" | "reject" | null>(initial);
  const [reason, setReason] = React.useState("");
  const [name, setName] = React.useState(defaultName);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!choice) return;
    if (choice === "reject" && !reason.trim()) {
      toast.error("Please give the reason for rejecting.");
      return;
    }
    setBusy(true);
    const res = await respondToQuotation(token, choice === "accept", reason, name);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      router.refresh();
      return;
    }
    toast.success(choice === "accept" ? "Thank you. The quotation is accepted." : "Thank you. Your answer was sent.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Button type="button" variant={choice === "accept" ? "default" : "outline"} className="h-12 text-base" aria-pressed={choice === "accept"} onClick={() => setChoice("accept")}>
          <Check className="size-5" /> Accept
        </Button>
        <Button type="button" variant={choice === "reject" ? "destructive" : "outline"} className="h-12 text-base" aria-pressed={choice === "reject"} onClick={() => setChoice("reject")}>
          <X className="size-5" /> Reject
        </Button>
      </div>
      {choice ? (
        <>
          {choice === "reject" ? (
            <Field>
              <FieldLabel htmlFor="reason">Reason for rejecting</FieldLabel>
              <Textarea id="reason" rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} required aria-required autoFocus />
              <FieldDescription>Tell us why, so we can send a better offer.</FieldDescription>
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="name">Your name (optional)</FieldLabel>
            <Input id="name" className="h-10" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </Field>
          <Button type="submit" variant={choice === "reject" ? "destructive" : "default"} className="h-12 w-full text-base" disabled={busy || (choice === "reject" && !reason.trim())}>
            {busy ? "Sending..." : choice === "accept" ? "Confirm acceptance" : "Send rejection"}
          </Button>
        </>
      ) : (
        <p className="text-center text-sm text-muted-foreground">Choose Accept or Reject.</p>
      )}
    </form>
  );
}
