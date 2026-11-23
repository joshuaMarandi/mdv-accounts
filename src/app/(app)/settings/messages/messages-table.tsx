"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusChip } from "@/components/patterns/status-chip";
import { formatDate } from "@/lib/utils";
import { retryMessage } from "./actions";

const TONE = { sent: "success", failed: "danger", pending: "warning", sending: "warning", skipped: "neutral" } as const;

export function MessagesTable({ rows, canRetry }: { rows: Record<string, unknown>[]; canRetry: boolean }) {
  const router = useRouter();
  return (
    <div className="page-card overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>To</TableHead>
            <TableHead>What</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Problem</TableHead>
            {canRetry ? <TableHead className="w-12" /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const status = String(r.status);
            return (
              <TableRow key={String(r.id)}>
                <TableCell className="whitespace-nowrap">{formatDate(String(r.created_at), true)}</TableCell>
                <TableCell>
                  <span className="text-xs text-muted-foreground uppercase">{String(r.channel)}</span> {String(r.recipient)}
                </TableCell>
                <TableCell className="max-w-sm truncate">{String(r.subject ?? r.template)}</TableCell>
                <TableCell>
                  <StatusChip status={status} tone={TONE[status as keyof typeof TONE] ?? "neutral"} label={status} />
                </TableCell>
                <TableCell className="max-w-xs text-sm text-danger">{r.last_error ? String(r.last_error) : ""}</TableCell>
                {canRetry ? (
                  <TableCell>
                    {status === "failed" || status === "skipped" ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Resend"
                        onClick={async () => {
                          const res = await retryMessage(String(r.id));
                          if (!res.ok) return toast.error(res.error);
                          toast.success("Queued again");
                          router.refresh();
                        }}
                      >
                        <RotateCcw className="size-4" />
                      </Button>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                Nothing sent yet.
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}
