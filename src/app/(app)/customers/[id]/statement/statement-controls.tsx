"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendStatement } from "@/app/(app)/payments/actions";

/** Dates of the statement, and emailing it. */
export function StatementControls({ customerId, from, to, emails }: { customerId: string; from: string; to: string; emails: string[] }) {
  const router = useRouter();
  const [f, setF] = React.useState(from);
  const [t, setT] = React.useState(to);
  const [toList, setToList] = React.useState(emails.join(", "));
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="page-card flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">From</span>
        <Input type="date" value={f} max={t} onChange={(e) => setF(e.target.value)} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">To</span>
        <Input type="date" value={t} min={f} onChange={(e) => setT(e.target.value)} />
      </label>
      <Button variant="outline" onClick={() => router.push(`/customers/${customerId}/statement?from=${f}&to=${t}`)}>
        Show
      </Button>
      <div className="ml-auto flex min-w-[18rem] flex-1 items-end gap-2">
        <label className="flex-1 text-sm">
          <span className="mb-1 block text-muted-foreground">Email to</span>
          <Input value={toList} onChange={(e) => setToList(e.target.value)} placeholder="address@example.com" />
        </label>
        <Button
          disabled={busy || !toList.trim()}
          onClick={async () => {
            setBusy(true);
            const res = await sendStatement(customerId, from, to, toList.split(/[,;\s]+/));
            setBusy(false);
            if (!res.ok) return toast.error(res.error);
            toast.success("Statement on its way");
          }}
        >
          <Mail /> Email
        </Button>
      </div>
    </div>
  );
}
