import type { Metadata } from "next";
import { Download, FileText } from "lucide-react";
import { DocumentPreview } from "@/components/sales/document-preview";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { docDataFromPublic } from "@/lib/data/documents";
import { KINDS, money, slugFor } from "@/lib/sales";
import { todayISO } from "@/lib/utils";

export const metadata: Metadata = { title: "Document", robots: { index: false, follow: false } };

/** The customer's view of a document from its link: the document, its balance, the PDF. No sign-in. */
export default async function PublicDocumentPage({ params, searchParams }: PageProps<"/p/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  // How it was opened (QR code, email button, plain link) is recorded in the document's history.
  const via = sp.via === "qr" || sp.via === "email" ? sp.via : "link";
  const { data } = await (await createClient()).rpc("public_document", { p_token: token, p_via: via });
  if (!data) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-[#f4f3ee] p-6">
        <div className="max-w-md rounded-xl border bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-[#0f3d34]">This link is not valid any more</h1>
          <p className="mt-2 text-sm text-[#55625e]">Ask the sender for a new copy of the document.</p>
        </div>
      </main>
    );
  }
  const doc = docDataFromPublic(data as Record<string, unknown>, await appUrl(), token);
  const d = doc.document;
  const kind = KINDS[slugFor(d.type)];
  return (
    <main className="min-h-svh bg-[#f4f3ee] px-3 py-6 md:py-10">
      <div className="mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-[#55625e]">{doc.company.legal_name || doc.company.name}</p>
          <p className="text-lg font-semibold text-[#0f3d34]">
            {kind.label} {d.number}
            {d.type === "invoice" && Number(d.balance) > 0 && d.status !== "void" ? <span className="ml-2 text-base font-normal text-[#17211e]">· {money(d.balance, d.currency)} due</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/p/${token}/pdf`} target="_blank" rel="noopener" className="inline-flex h-12 items-center gap-2 rounded-lg border border-[#0f5c4d]/45 bg-white px-5 font-semibold text-[#0f5c4d] hover:border-[#0f5c4d] hover:bg-[#0f5c4d]/10">
            <FileText className="size-5" /> View PDF
          </a>
          <a href={`/p/${token}/pdf?download=1`} download className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#0f5c4d] px-6 text-base font-semibold text-white shadow-xs hover:bg-[#0f5c4d]/85 active:translate-y-px">
            <Download className="size-5" /> Download
          </a>
        </div>
      </div>
      <DocumentPreview data={doc} today={todayISO()} />
      <p className="mt-6 text-center text-xs text-[#55625e]">Sent through Accounts</p>
    </main>
  );
}
