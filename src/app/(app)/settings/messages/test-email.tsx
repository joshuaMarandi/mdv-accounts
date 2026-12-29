"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, CircleDashed, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/utils";
import { sendTestEmail, type TestEmailResult } from "./actions";

/** "Send test email": logs in to the email server, sends a test email and shows what the server said. */
export function TestEmailButton({ defaultTo, configured }: { defaultTo: string; configured: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={!configured} title={configured ? undefined : "Set SMTP_USER and SMTP_PASSWORD first"}>
        <Send className="size-4" />
        Send test email
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <TestEmailForm defaultTo={defaultTo} onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function TestEmailForm({ defaultTo, onClose }: { defaultTo: string; onClose: () => void }) {
  const [to, setTo] = React.useState(defaultTo);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<TestEmailResult | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const res = await sendTestEmail(to);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setResult(res.data);
    if (res.data.sent) toast.success("Test email sent");
    else toast.error("The test email was not sent");
  }

  return (
    <form onSubmit={send} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Send test email</DialogTitle>
        <DialogDescription>Checks the email server login, then sends a test email the same way documents are sent.</DialogDescription>
      </DialogHeader>

      <Field>
        <FieldLabel htmlFor="test-to">Send to</FieldLabel>
        <Input id="test-to" type="email" className="h-10" value={to} onChange={(e) => setTo(e.target.value)} required aria-required />
        <FieldDescription>Use a mailbox you can open, for example a Gmail address, to see whether it lands in the inbox or in spam.</FieldDescription>
      </Field>

      {result ? <TestResult r={result} /> : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Sending..." : result ? "Send again" : "Send test email"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Step({ state, title, children }: { state: "ok" | "fail" | "skip"; title: string; children?: React.ReactNode }) {
  const Icon = state === "ok" ? CheckCircle2 : state === "fail" ? XCircle : CircleDashed;
  const tone = state === "ok" ? "text-success" : state === "fail" ? "text-danger" : "text-muted-foreground";
  return (
    <li className="flex gap-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {title}
          <span className="sr-only">: {state === "ok" ? "passed" : state === "fail" ? "failed" : "not reached"}</span>
        </p>
        {children ? <div className="text-muted-foreground mt-0.5 text-xs break-words">{children}</div> : null}
      </div>
    </li>
  );
}

function TestResult({ r }: { r: TestEmailResult }) {
  return (
    <div className="grid gap-3 rounded-xl border p-4">
      <ol className="grid gap-3">
        <Step state={r.connected ? "ok" : "fail"} title="Logged in to the email server">
          {r.server}
          {!r.connected && r.error ? <p className="text-danger mt-1">{r.error}</p> : null}
        </Step>
        <Step state={r.sent ? "ok" : r.connected ? "fail" : "skip"} title="The server accepted the email">
          {r.sent ? (
            <>
              <p>Reply: {r.response || "OK"}</p>
              {r.accepted.length ? <p>Accepted: {r.accepted.join(", ")}</p> : null}
              {r.rejected.length ? <p className="text-danger">Refused: {r.rejected.join(", ")}</p> : null}
            </>
          ) : r.connected && r.error ? (
            <p className="text-danger">{r.error}</p>
          ) : null}
        </Step>
        <Step state="skip" title="Delivered to the inbox">
          Only the mailbox can confirm this. Open {r.to}
          {r.cc ? ` and ${r.cc}` : ""} and look in the inbox and in spam.
        </Step>
      </ol>
      <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-xs">
        <dt>From</dt>
        <dd className="break-words">{r.from}</dd>
        <dt>To</dt>
        <dd className="break-words">{r.to}</dd>
        {r.cc ? (
          <>
            <dt>Copy to</dt>
            <dd className="break-words">{r.cc}</dd>
          </>
        ) : null}
        <dt>Time</dt>
        <dd>{formatDate(r.at, true)}</dd>
        {r.messageId ? (
          <>
            <dt>Message ID</dt>
            <dd className="break-all">{r.messageId}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}
