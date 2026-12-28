import QRCode from "qrcode";
import type { ReceiptData } from "@/lib/pdf/documents";
import { companyAddressLine, qrCaption } from "@/lib/document-text";
import { METHODS, money } from "@/lib/sales";
import { formatDate } from "@/lib/utils";
import { sealDate, sealSvg, sealText } from "@/lib/seal";

const nf2 = (v: number) =>
  Number(v).toLocaleString("en-TZ", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/**
 * The receipt as printed, on screen: letterhead, receipt number with the payment reference under it, the
 * paid invoices (each a link to its public page) with the amount received and the outstanding balance,
 * then the QR code bottom left, and the company seal with the authorised signature bottom right.
 */
export async function ReceiptPreview({ data }: { data: ReceiptData }) {
  const p = data.payment;
  const c = data.company;
  const cur = p.currency;
  const qr = data.publicUrl
    ? await QRCode.toDataURL(`${data.publicUrl}?via=qr`, {
        margin: 0,
        width: 200,
        color: { dark: "#0f3d34", light: "#ffffff" },
      })
    : null;
  const facts: [string, string][] = [
    ["Receipt number", p.receipt_number ?? "Pending"],
    ["Reference number", p.reference?.trim() || "-"],
    ["Date", formatDate(p.payment_date)],
    ["Received from", data.customer.name],
    ["Amount", money(p.amount, cur)],
    ["Method", METHODS[p.method] ?? p.method],
  ];
  const credit = Number(p.unallocated) > 0;
  return (
    <article className="mx-auto w-full max-w-[860px] overflow-hidden rounded-xl border bg-white text-[#17211e] shadow-sm">
      <div className="h-1 bg-[#0f3d34]" />
      <div className="p-6 md:p-10">
        <header className="flex items-center gap-4 border-b-[1.5px] border-[#0f5c4d] pb-4">
          {c.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo
            <img
              src={c.logo_url}
              alt=""
              className="max-h-20 max-w-[200px] shrink-0 object-contain"
            />
          ) : null}
          <div className="min-w-0">
            <p className="text-base font-bold">{c.legal_name || c.name}</p>
            <p className="text-[10px] text-[#55625e]">
              {companyAddressLine(c)}
            </p>
            <p className="text-[10px] text-[#55625e]">
              {[c.phone, c.email, c.website].filter(Boolean).join(" | ")}
            </p>
            <p className="text-[10px] text-[#55625e]">
              {[c.tin ? `TIN ${c.tin}` : "", c.vrn ? `VRN ${c.vrn}` : ""]
                .filter(Boolean)
                .join("   ")}
            </p>
          </div>
        </header>

        <h1 className="my-6 text-center text-2xl font-bold tracking-tight text-[#0f3d34] uppercase">
          Receipt
        </h1>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[#55625e]">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="head-keep">
              <tr className="bg-[#0f3d34] text-left text-xs text-white">
                <th className="w-8 px-2 py-2 text-center font-bold">#</th>
                <th className="px-2 py-2 font-bold">
                  {data.lines.length > 1 ? "Paid invoices" : "Paid invoice"}
                </th>
                <th className="px-2 py-2 text-right font-bold">
                  Amount received ({cur})
                </th>
                <th className="px-2 py-2 text-right font-bold">
                  Outstanding balance ({cur})
                </th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l, i) => (
                <tr
                  key={`${l.number}-${i}`}
                  className="odd:bg-white even:bg-[#f4f3ee]"
                >
                  <td className="px-2 py-2 text-center tabular-nums">
                    {i + 1}
                  </td>
                  <td className="px-2 py-2">
                    {l.url ? (
                      <a
                        href={l.url}
                        className="font-semibold text-[#0f5c4d] underline underline-offset-2 hover:text-[#0f3d34]"
                      >
                        {l.number ?? "Invoice"}
                      </a>
                    ) : (
                      (l.number ?? "Invoice")
                    )}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {nf2(l.amount)}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {nf2(l.outstanding)}
                  </td>
                </tr>
              ))}
              {credit ? (
                <tr className="odd:bg-white even:bg-[#f4f3ee]">
                  <td className="px-2 py-2 text-center tabular-nums">
                    {data.lines.length + 1}
                  </td>
                  <td className="px-2 py-2">
                    Kept as credit for the next invoice
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {nf2(p.unallocated)}
                  </td>
                  <td className="px-2 py-2 text-right">-</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <footer className="mt-10 flex items-end justify-between gap-6">
          <div>
            {qr ? (
              <figure className="w-28">
                {/* eslint-disable-next-line @next/next/no-img-element -- QR code made on the server */}
                <img
                  src={qr}
                  alt="QR code to view or download this receipt"
                  className="size-24"
                />
                <figcaption className="mt-1 text-[10px] leading-tight text-[#55625e]">
                  {qrCaption("Receipt")}
                </figcaption>
              </figure>
            ) : null}
          </div>
          <div className="flex items-end gap-3">
            {p.status !== "rejected" ? (
              data.signer?.seal ? (
                // eslint-disable-next-line @next/next/no-img-element -- the company seal from the settings
                <img
                  src={data.signer.seal}
                  alt="Company seal"
                  className="size-28 shrink-0 object-contain"
                />
              ) : (
                // The seal drawn by the system, with the payment date in the middle.
                <div
                  className="size-28 shrink-0"
                  dangerouslySetInnerHTML={{
                    __html: sealSvg(
                      sealText(c),
                      sealDate(p.payment_date),
                      `seal-rc-${p.receipt_number ?? "x"}`,
                    ),
                  }}
                />
              )
            ) : null}
            <div className="w-60">
              <div className="flex h-14 items-end">
                {data.signer?.signature ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the director's saved signature
                  <img
                    src={data.signer.signature}
                    alt="Authorised signature"
                    className="max-h-14 max-w-full object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-[#55625e] pt-1 text-xs text-[#55625e]">
                Authorised signature
              </div>
            </div>
          </div>
        </footer>
      </div>
    </article>
  );
}
