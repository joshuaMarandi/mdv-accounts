"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";

/** The person's own name, phone and position, and a new password. */
export function ProfileForm({ userId, initial }: { userId: string; initial: { full_name: string; phone: string; job_title: string } }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [pw, setPw] = React.useState({ a: "", b: "" });
  const [busy, setBusy] = React.useState(false);

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient()
      .from("profiles")
      .update({ full_name: v.full_name.trim(), phone: v.phone.trim() || null, job_title: v.job_title.trim() || null })
      .eq("id", userId);
    setBusy(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Your details are saved");
      router.refresh();
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.a.length < 8) return toast.error("Use at least 8 characters.");
    if (pw.a !== pw.b) return toast.error("The two passwords are not the same.");
    setBusy(true);
    const { error } = await createClient().auth.updateUser({ password: pw.a });
    setBusy(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Password changed");
      setPw({ a: "", b: "" });
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={saveDetails} className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Your details</h2>
        <Field>
          <FieldLabel htmlFor="full_name">Full name</FieldLabel>
          <Input id="full_name" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="job_title">Position</FieldLabel>
          <Input id="job_title" value={v.job_title} onChange={(e) => setV({ ...v, job_title: e.target.value })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="phone">Phone</FieldLabel>
          <Input id="phone" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} placeholder="+255…" />
        </Field>
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </form>
      <form onSubmit={savePassword} className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Change password</h2>
        <Field>
          <FieldLabel htmlFor="pw-a">New password</FieldLabel>
          <Input id="pw-a" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pw-b">Type it again</FieldLabel>
          <Input id="pw-b" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
        </Field>
        <Button type="submit" variant="outline" disabled={busy || !pw.a}>
          Change password
        </Button>
      </form>
    </div>
  );
}
