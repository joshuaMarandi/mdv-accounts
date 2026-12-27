import type { Metadata } from "next";
import { CheckCircle2, Download, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { formatDate } from "@/lib/utils";
import { purposesOf } from "@/lib/messaging/templates";
import { ReceivedForm } from "./received-form";

export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };

type Inv = {
  number: string | null; status: string; currency: string; total: number; balance: number; issue_date: string; due_date: string | null; subject: string | null;
  received_at: string | null; received_by: string | null; public_token: string | null; customer: string | null; company: string | null; recipient: string | null;
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-svh items-start justify-center px-3 py-8 md:py-14">
      <div className="page-card w-full max-w-lg overflow-hidden">
        <div className="h-1 bg-sidebar" />
        <div className="space-y-5 p-6 md:p-8">{children}</div>
      </div>
    </main>
  );
}

/**
 * Confirm receipt of an invoice from the emailed link. No sign-in: the link's token is checked on the
 * server, and each recipient has their own link, so the confirmation carries their name.
 */
export default async function InvoiceReceivedPage({ params }: PageProps<"/r/[token]">) {
  const { token } = await params;
  const { data } = await (await createClient()).rpc("invoice_by_receipt_token", { p_token: token });
  const inv = data as Inv | null;
  if (!inv) {
    return (
      <Shell>
        <h1 className="text-xl font-semibold text-primary">This link is not valid</h1>
        <p className="text-sm text-muted-foreground">Please use the link in the newest email, or ask the sender for a new copy.</p>
      </Shell>
    );
  }
  const purposes = purposesOf(inv.subject);
  return (
    <Shell>
      <div>
        <p className="text-sm text-muted-foreground">{inv.company}</p>
        <h1 className="text-2xl font-semibold">Invoice {inv.number ?? ""}</h1>
        <p className="mt-1 text-sm text-muted-foreground">For {inv.recipient ? `${inv.recipient}, ${inv.customer}` : inv.customer}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Total</dt>
        <dd className="font-semibold tabular-nums">{money(inv.total, inv.currency)}</dd>
        {purposes.length ? (
          <>
            <dt className="text-muted-foreground">For</dt>
            <dd>
              {purposes.length === 1 ? (
                purposes[0]
              ) : (
                <ul className="list-disc pl-4">
                  {purposes.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
            </dd>
          </>
        ) : null}
        {inv.due_date ? (
          <>
            <dt className="text-muted-foreground">Due date</dt>
            <dd>{formatDate(inv.due_date)}</dd>
          </>
        ) : null}
      </dl>
      {inv.public_token ? (
        <div className="flex flex-wrap gap-2">
          <a href={`/p/${inv.public_token}?via=email`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/45 px-4 text-sm font-medium text-primary hover:border-primary hover:bg-primary/10">
            <FileText className="size-4" /> View the invoice
          </a>
          <a href={`/p/${inv.public_token}/pdf?download=1`} download className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/45 px-4 text-sm font-medium text-primary hover:border-primary hover:bg-primary/10">
            <Download className="size-4" /> Download PDF
          </a>
        </div>
      ) : null}
      {inv.received_at ? (
        <div className="status-chip-success rounded-lg p-4">
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="size-5" /> Thank you for confirming receipt of the invoice.
          </p>
          <p className="mt-1 text-sm">
            Confirmed{inv.received_by ? ` by ${inv.received_by}` : ""} on {formatDate(inv.received_at, true)}. Receipt cannot be confirmed again from this link.
          </p>
        </div>
      ) : inv.status === "void" ? (
        <p className="text-sm text-muted-foreground">This invoice was cancelled. Please contact {inv.company}.</p>
      ) : (
        <ReceivedForm token={token} defaultName={inv.recipient ?? ""} />
      )}
    </Shell>
  );
}
