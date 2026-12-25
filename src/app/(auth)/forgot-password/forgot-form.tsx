"use client";

import * as React from "react";
import Link from "next/link";
import { requestPasswordReset } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AUTH_INPUT, AUTH_LABEL } from "@/components/auth/auth-input";

export function ForgotPasswordForm() {
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await requestPasswordReset(email);
    setBusy(false);
    setSent(true);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {sent ? (
        <Alert>
          <AlertDescription>If that address has an account, a link to set a new password is on its way. Check your inbox and spam folder.</AlertDescription>
        </Alert>
      ) : null}
      <Field>
        <FieldLabel htmlFor="email" className={AUTH_LABEL}>
          Email
        </FieldLabel>
        <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={AUTH_INPUT} />
      </Field>
      <Button type="submit" size="lg" className="h-12 w-full" disabled={busy || sent}>
        Send the link
      </Button>
      <p className="text-center text-sm">
        <Link href="/login" className="font-medium text-[#0f5c4d] underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}
