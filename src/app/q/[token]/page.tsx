import type { Metadata } from "next";
import { CheckCircle2, Download, FileText, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { formatDate } from "@/lib/utils";
import { purposesOf } from "@/lib/messaging/templates";
import { RespondForm } from "./respond-form";

export const metadata: Metadata = { title: "Quotation", robots: { index: false, follow: false } };

type Q = {
  number: string | null; revision: number; status: string; currency: string; total: number; issue_date: string; valid_until: string | null; subject: string | null;
  responded_at: string | null; responded_by: string | null; response_reason: string | null; public_token: string | null; customer: string | null; company: string | null;
  /** The contact this link was sent to. */
  recipient: string | null;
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
 * Accept or reject a quotation from the emailed link. No sign-in: the link's token is checked on the server.
 * Each recipient has their own link, so the answer (and every opening) is recorded with their name.
 */
export default async function QuotationResponsePage({ params, searchParams }: PageProps<"/q/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const { data } = await (await createClient()).rpc("quotation_by_action", { p_token: token });
  const q = data as Q | null;
  if (!q) {
    return (
      <Shell>
        <h1 className="text-xl font-semibold text-primary">This link is not valid any more</h1>
        <p className="text-sm text-muted-foreground">The quotation may have been revised and sent again. Please use the newest email, or ask the sender for a new copy.</p>
      </Shell>
    );
  }
  const label = `Quotation ${q.number ?? ""}${q.revision > 1 ? ` (Rev ${q.revision})` : ""}`;
  const answered = q.status === "accepted" || q.status === "declined";
  const open = q.status === "sent";
  const purposes = purposesOf(q.subject);
  const initial = sp.answer === "accept" || sp.answer === "reject" ? sp.answer : null;
  return (
    <Shell>
      <div>
        <p className="text-sm text-muted-foreground">{q.company}</p>
        <h1 className="text-2xl font-semibold">{label}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          For {q.recipient ? `${q.recipient}, ${q.customer}` : q.customer}
        </p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Total</dt>
        <dd className="font-semibold tabular-nums">{money(q.total, q.currency)}</dd>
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
        {q.valid_until ? (
          <>
            <dt className="text-muted-foreground">Valid until</dt>
            <dd>{formatDate(q.valid_until)}</dd>
          </>
        ) : null}
      </dl>
      {q.public_token ? (
        <div className="flex flex-wrap gap-2">
          <a href={`/p/${q.public_token}?via=email`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/45 px-4 text-sm font-medium text-primary hover:border-primary hover:bg-primary/10">
            <FileText className="size-4" /> View the quotation
          </a>
          <a href={`/p/${q.public_token}/pdf?download=1`} download className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/45 px-4 text-sm font-medium text-primary hover:border-primary hover:bg-primary/10">
            <Download className="size-4" /> Download PDF
          </a>
        </div>
      ) : null}
      {answered ? (
        <div className={q.status === "accepted" ? "status-chip-success rounded-lg p-4" : "status-chip-danger rounded-lg p-4"}>
          <p className="flex items-center gap-2 font-semibold">
            {q.status === "accepted" ? <CheckCircle2 className="size-5" /> : <XCircle className="size-5" />}
            {q.status === "accepted" ? "Thank you for accepting the quotation." : "Thank you for your feedback."}
          </p>
          <p className="mt-1 text-sm">
            {q.status === "accepted" ? "Accepted" : "Rejected"}
            {q.responded_by ? ` by ${q.responded_by}` : ""}
            {q.responded_at ? ` on ${formatDate(q.responded_at, true)}` : ""}.
          </p>
          {q.response_reason ? <p className="mt-1 text-sm">Reason: {q.response_reason}</p> : null}
          <p className="mt-2 text-sm">It cannot be answered again from this link.</p>
        </div>
      ) : open ? (
        <RespondForm token={token} initial={initial} defaultName={q.recipient ?? ""} />
      ) : (
        <p className="text-sm text-muted-foreground">This quotation can no longer be answered. Please contact {q.company}.</p>
      )}
    </Shell>
  );
}
