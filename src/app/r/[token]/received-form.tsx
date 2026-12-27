"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { confirmReceipt } from "./actions";

/** One button: Received (the name is optional; the contact's name is used when it is left empty). */
export function ReceivedForm({ token, defaultName = "" }: { token: string; defaultName?: string }) {
  const router = useRouter();
  const [name, setName] = React.useState(defaultName);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await confirmReceipt(token, name);
    setBusy(false);
    if (!res.ok) toast.error(res.error);
    else toast.success("Thank you for confirming receipt of the invoice.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field>
        <FieldLabel htmlFor="name">Your name (optional)</FieldLabel>
        <Input id="name" className="h-10" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      <Button type="submit" className="h-12 w-full text-base" disabled={busy}>
        <Check className="size-5" /> {busy ? "Sending..." : "Received"}
      </Button>
    </form>
  );
}
