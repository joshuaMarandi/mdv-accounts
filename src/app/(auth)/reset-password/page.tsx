import type { Metadata } from "next";
import { ResetPasswordForm } from "./reset-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Choose a password" };

/** Opened from an invitation or password reset email (the link has already signed the person in). */
export default function ResetPasswordPage() {
  return (
    <AuthShell title="Choose your password" description="At least 8 characters. You will use it with your email to sign in.">
      <ResetPasswordForm />
    </AuthShell>
  );
}
