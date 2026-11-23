import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") ? sp.next : "/dashboard";
  return (
    <AuthShell title="Sign in" description="Use the email and password of your MDV Accounts account.">
      <LoginForm next={next} inactive={sp.inactive === "1" || sp.no_company === "1"} />
    </AuthShell>
  );
}
