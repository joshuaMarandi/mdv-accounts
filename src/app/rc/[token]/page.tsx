import type { Metadata } from "next";
import { Download, FileText } from "lucide-react";
import { ReceiptPreview } from "@/components/payments/receipt-preview";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/app-url";
import { receiptFromPublic } from "@/lib/data/payments";

export const metadata: Metadata = { title: "Receipt", robots: { index: false, follow: false } };

/** The customer's view of a receipt from its link or QR code: the receipt and its PDF. No sign-in. */
export default async function PublicReceiptPage({ params }: PageProps<"/rc/[token]">) {
  const { token } = await params;
  const { data } = await (await createClient()).rpc("public_receipt", { p_token: token });
  if (!data) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-[#f4f3ee] p-6">
        <div className="max-w-md rounded-xl border bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-[#0f3d34]">This link is not valid any more</h1>
          <p className="mt-2 text-sm text-[#55625e]">Ask the sender for a new copy of the receipt.</p>
        </div>
      </main>
    );
  }
  const r = receiptFromPublic(data as Record<string, unknown>, await appUrl(), token);
  return (
    <main className="min-h-svh bg-[#f4f3ee] px-3 py-6 md:py-10">
      <div className="mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-[#55625e]">{r.company.legal_name || r.company.name}</p>
          <p className="text-lg font-semibold text-[#0f3d34]">Receipt {r.payment.receipt_number}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/rc/${token}/pdf`} target="_blank" rel="noopener" className="inline-flex h-12 items-center gap-2 rounded-lg border border-[#0f5c4d]/45 bg-white px-5 font-semibold text-[#0f5c4d] hover:border-[#0f5c4d] hover:bg-[#0f5c4d]/10">
            <FileText className="size-5" /> View PDF
          </a>
          <a href={`/rc/${token}/pdf?download=1`} download className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#0f5c4d] px-6 text-base font-semibold text-white shadow-xs hover:bg-[#0f5c4d]/85 active:translate-y-px">
            <Download className="size-5" /> Download
          </a>
        </div>
      </div>
      <ReceiptPreview data={r} />
      <p className="mt-6 text-center text-xs text-[#55625e]">Sent through Accounts</p>
    </main>
  );
}
