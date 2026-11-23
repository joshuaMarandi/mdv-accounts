import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shell/page-title";
import { ACTION_LABELS, type PermissionAction } from "@/lib/permissions";

export default async function NoAccessPage({ searchParams }: PageProps<"/no-access">) {
  const sp = await searchParams;
  const action = (typeof sp.action === "string" ? sp.action : "view") as PermissionAction;
  return (
    <>
      <PageHeader title="No access" />
      <div className="mx-auto max-w-lg rounded-2xl border bg-card p-8 text-center">
        <ShieldAlert className="mx-auto size-10 text-warning" aria-hidden="true" />
        <h2 className="mt-4 text-xl font-semibold">You cannot {(ACTION_LABELS[action] ?? "view").toLowerCase()} this page</h2>
        <p className="mt-2 text-sm text-muted-foreground">Your role does not include it. Ask the director to give your role this permission.</p>
        <Button asChild className="mt-6">
          <Link href="/dashboard">Back to the dashboard</Link>
        </Button>
      </div>
    </>
  );
}
