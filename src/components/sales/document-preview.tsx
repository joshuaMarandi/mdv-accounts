import QRCode from "qrcode";
import type { DocData } from "@/lib/pdf/documents";
import { KINDS, money, slugFor } from "@/lib/sales";
import { documentTotals, totalLines } from "@/lib/totals";
import { formatDate } from "@/lib/utils";

const nf2 = (v: number) => Number(v).toLocaleString("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyUnit = (q: number, unit: string | null | undefined) => `${Number(q).toLocaleString("en-TZ", { maximumFractionDigits: 3 })}${unit && unit !== "item" ? ` ${unit}` : ""}`;

/**
 * The document as printed, on screen: letterhead with the logo, bill-to and the details (label next to
 * value), lines (Desc, Qty, Price, Amount), the total card, terms and conditions, then the QR code
 * bottom left and the signature bottom right. No status seal on the paper copy.
 */
export async function DocumentPreview({ data }: { data: DocData; today?: string }) {
  const d = data.document;
  const kind = KINDS[slugFor(d.type)];
  const cur = d.currency;
  const isDN = d.type === "delivery_note";
  const c = data.company;
  const rev = Number(d.revision ?? 1);
  const legacy = d.vat_rate === null || d.vat_rate === undefined;
  const qr = data.publicUrl ? await QRCode.toDataURL(data.publicUrl, { margin: 0, width: 200, color: { dark: "#0f3d34", light: "#ffffff" } }) : null;
  const facts = [
    ["Number", `${d.number ?? "Draft"}${rev > 1 ? ` (Rev ${rev})` : ""}`],
    ["Date", formatDate(d.issue_date)],
    d.type === "invoice" && d.due_date ? ["Due date", formatDate(d.due_date)] : null,
    d.type === "quotation" && d.valid_until ? ["Valid until", formatDate(d.valid_until)] : null,
    d.reference ? ["Your reference", d.reference] : null,
    data.source?.number ? [d.type === "credit_note" ? "For invoice" : "From", data.source.number] : null,
    data.project ? ["Project", data.project.name] : null,
  ].filter(Boolean) as [string, string][];
  const t = documentTotals(d);

  return (
    <article className="mx-auto w-full max-w-[860px] overflow-hidden rounded-xl border bg-white text-[#17211e] shadow-sm">
      <div className="h-1 bg-[#0f3d34]" />
      <div className="p-6 md:p-10">
        <header className="flex items-center gap-4 border-b-[1.5px] border-[#0f5c4d] pb-4">
          {c.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo
            <img src={c.logo_url} alt="" className="max-h-14 max-w-[140px] shrink-0 object-contain" />
          ) : null}
          <div className="min-w-0">
            <p className="text-base font-bold">{c.legal_name || c.name}</p>
            <p className="text-[10px] text-[#55625e]">{[c.address, c.city, c.country].filter(Boolean).join(", ")}</p>
            <p className="text-[10px] text-[#55625e]">{[c.phone, c.email, c.website].filter(Boolean).join(" | ")}</p>
            <p className="text-[10px] text-[#55625e]">{[c.tin ? `TIN ${c.tin}` : "", c.vrn ? `VRN ${c.vrn}` : ""].filter(Boolean).join("   ")}</p>
          </div>
        </header>

        <h1 className="my-6 text-center text-2xl font-bold tracking-tight text-[#0f3d34] uppercase">{kind.title}</h1>

        <div className="flex flex-wrap justify-between gap-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-[#55625e] uppercase">{isDN ? "Deliver to" : "Bill to"}</p>
            <p className="mt-1 font-semibold">{data.customer.name}</p>
            <p className="text-sm text-[#3f4a46]">{[data.customer.address, data.customer.city].filter(Boolean).join(", ")}</p>
            <p className="text-sm text-[#3f4a46]">{[data.customer.phone, data.customer.email].filter(Boolean).join(" | ")}</p>
            <p className="text-sm text-[#3f4a46]">{[data.customer.tin ? `TIN ${data.customer.tin}` : "", data.customer.vrn ? `VRN ${data.customer.vrn}` : ""].filter(Boolean).join("   ")}</p>
          </div>
          <dl className="grid grid-cols-[auto_auto] content-start gap-x-3 gap-y-1 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-[#55625e]">{k}</dt>
                <dd className="font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {d.subject ? <p className="mt-5 font-semibold">{d.subject}</p> : null}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="head-keep">
              <tr className="bg-[#0f3d34] text-left text-xs text-white">
                <th className="px-2 py-2 font-bold">Desc</th>
                <th className="px-2 py-2 text-right font-bold">Qty</th>
                {!isDN ? (
                  <>
                    <th className="px-2 py-2 text-right font-bold">Price</th>
                    <th className="px-2 py-2 text-right font-bold">Amount ({cur})</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr key={i} className="odd:bg-white even:bg-[#f4f3ee]">
                  <td className="px-2 py-2 align-top">{l.description}</td>
                  <td className="px-2 py-2 text-right align-top whitespace-nowrap tabular-nums">{qtyUnit(l.quantity, l.unit)}</td>
                  {!isDN ? (
                    <>
                      <td className="px-2 py-2 text-right align-top tabular-nums">{nf2(l.unit_price)}</td>
                      <td className="px-2 py-2 text-right align-top tabular-nums">{nf2(legacy ? (d.prices_include_vat ? l.line_total : l.line_net) : l.line_total)}</td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!isDN ? (
          <dl className="mt-4 ml-auto grid w-full max-w-sm grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-lg bg-[#f4f3ee] p-4 text-sm">
            {totalLines(t).map((l) => (
              <div key={l.label} className="contents">
                <dt className={l.strong ? "font-bold text-[#0f3d34]" : undefined}>{l.label}</dt>
                <dd className={l.strong ? "text-right font-bold text-[#0f3d34] tabular-nums" : "text-right tabular-nums"}>
                  {l.minus && l.value ? "- " : ""}
                  {money(l.value, cur)}
                </dd>
              </div>
            ))}
            {d.type === "invoice" && (Number(d.paid_total) > 0 || Number(d.credited_total) > 0) ? (
              <>
                {Number(d.paid_total) > 0 ? (
                  <>
                    <dt>Paid</dt>
                    <dd className="text-right tabular-nums">- {money(d.paid_total, cur)}</dd>
                  </>
                ) : null}
                {Number(d.credited_total) > 0 ? (
                  <>
                    <dt>Credited</dt>
                    <dd className="text-right tabular-nums">- {money(d.credited_total, cur)}</dd>
                  </>
                ) : null}
                <dt className="font-bold text-[#0f3d34]">Balance due</dt>
                <dd className="text-right font-bold text-[#0f3d34] tabular-nums">{money(d.balance, cur)}</dd>
              </>
            ) : null}
          </dl>
        ) : d.delivered_to ? (
          <p className="mt-4 text-sm">
            Received by <strong>{d.delivered_to}</strong>
            {d.delivered_at ? ` on ${formatDate(d.delivered_at)}` : ""}.
          </p>
        ) : null}

        <div className="mt-6 space-y-4 text-sm">
          {(d.type === "invoice" || d.type === "quotation") && c.payment_details ? (
            <section>
              <p className="text-xs font-semibold tracking-wide text-[#0f5c4d] uppercase">Payment details</p>
              <p className="whitespace-pre-line">{c.payment_details}</p>
            </section>
          ) : null}
          {d.terms ? (
            <section>
              <p className="text-xs font-semibold tracking-wide text-[#0f5c4d] uppercase">Terms and conditions</p>
              <p className="whitespace-pre-line">{d.terms}</p>
            </section>
          ) : null}
          {d.status === "void" ? <p className="font-semibold text-[#8a1c12]">This document is void{d.void_reason ? `: ${d.void_reason}` : "."}</p> : null}
        </div>

        <footer className="mt-10 flex items-end justify-between gap-6">
          <div className="flex items-end gap-3">
            {qr ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- QR code made on the server */}
                <img src={qr} alt="QR code to view and download this document" className="size-24" />
                <p className="text-[10px] leading-tight text-[#55625e]">
                  Scan to view and
                  <br />
                  download this document
                </p>
              </>
            ) : null}
          </div>
          <div className="w-60">
            <div className="flex h-14 items-end">
              {data.signer?.signature && !isDN ? (
                // eslint-disable-next-line @next/next/no-img-element -- the signer's saved signature
                <img src={data.signer.signature} alt={`Signature of ${data.signer.name ?? "the signer"}`} className="max-h-14 max-w-full object-contain" />
              ) : null}
            </div>
            <div className="border-t border-[#55625e] pt-1 text-xs text-[#55625e]">
              {isDN ? (
                "Received by (name and signature)"
              ) : data.signer?.name ? (
                <>
                  <p className="font-semibold text-[#17211e]">{data.signer.name}</p>
                  <p>{[data.signer.job_title, data.signer.signed_at ? `Signed ${formatDate(data.signer.signed_at)}` : ""].filter(Boolean).join(" · ") || "Authorised signature"}</p>
                </>
              ) : (
                "Authorised signature"
              )}
            </div>
          </div>
        </footer>
      </div>
    </article>
  );
}
