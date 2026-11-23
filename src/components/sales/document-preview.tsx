import type { DocData } from "@/lib/pdf/documents";
import { displayStatus, KINDS, money, slugFor, statusMeta } from "@/lib/sales";
import { cn, formatDate } from "@/lib/utils";

const SEAL: Record<string, string> = {
  paid: "border-[#0b4a3d] text-[#0b4a3d]",
  accepted: "border-[#0b4a3d] text-[#0b4a3d]",
  delivered: "border-[#0b4a3d] text-[#0b4a3d]",
  applied: "border-[#0b4a3d] text-[#0b4a3d]",
  approved: "border-[#0b4a3d] text-[#0b4a3d]",
  partly_paid: "border-[#6b4300] text-[#6b4300]",
  expired: "border-[#6b4300] text-[#6b4300]",
  overdue: "border-[#8a1c12] text-[#8a1c12]",
  void: "border-[#8a1c12] text-[#8a1c12]",
  declined: "border-[#8a1c12] text-[#8a1c12]",
  sent: "border-[#3f4a46] text-[#3f4a46]",
  issued: "border-[#3f4a46] text-[#3f4a46]",
  cancelled: "border-[#3f4a46] text-[#3f4a46]",
  draft: "border-[#3f4a46] text-[#3f4a46]",
};

/** The document as printed, on screen: letterhead, name with its dated seal, bill-to, lines, totals. */
export function DocumentPreview({ data, today }: { data: DocData; today: string }) {
  const d = data.document;
  const kind = KINDS[slugFor(d.type)];
  const cur = d.currency;
  const isDN = d.type === "delivery_note";
  const shown = displayStatus(d, today);
  const c = data.company;
  return (
    <article className="mx-auto w-full max-w-[860px] rounded-xl border bg-white p-6 text-[#17211e] shadow-sm md:p-10">
      <header className="flex items-start justify-between gap-4 border-b-2 border-[#0f3d34] pb-4">
        <div className="min-w-0">
          <p className="text-xl font-bold text-[#0f3d34]">{c.legal_name || c.name}</p>
          <p className="mt-1 text-xs text-[#55625e]">{[c.address, c.city, c.country].filter(Boolean).join(", ")}</p>
          <p className="text-xs text-[#55625e]">{[c.phone, c.email, c.website].filter(Boolean).join(" | ")}</p>
          <p className="text-xs text-[#55625e]">{[c.tin ? `TIN ${c.tin}` : "", c.vrn ? `VRN ${c.vrn}` : ""].filter(Boolean).join("   ")}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG mark */}
        <img src="/brand/mdv-mark.svg" alt="" className="size-14 shrink-0 rounded-lg" />
      </header>

      <div className="relative mt-6 mb-6 flex min-h-[110px] flex-col items-center justify-center text-center">
        <h1 className="px-[120px] text-[26px] font-black tracking-tight text-[#0f3d34] uppercase">{kind.title}</h1>
        <div className="mx-auto mt-2 h-[3px] w-16 bg-[#d98b1f]" />
        {SEAL[shown] ? (
          <div className={cn("pointer-events-none absolute top-1/2 right-0 flex size-[104px] -translate-y-1/2 -rotate-[10deg] flex-col items-center justify-center rounded-full border-[3px] text-center opacity-90 outline outline-1 outline-offset-[-9px]", SEAL[shown])}>
            <span className="text-sm leading-tight font-black uppercase">{statusMeta(shown).label}</span>
            <span className="text-[10px]">{formatDate(shown === "draft" ? today : d.issue_date)}</span>
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#55625e] uppercase">{isDN ? "Deliver to" : "Bill to"}</p>
          <p className="mt-1 font-semibold">{data.customer.name}</p>
          <p className="text-sm text-[#3f4a46]">{[data.customer.address, data.customer.city].filter(Boolean).join(", ")}</p>
          <p className="text-sm text-[#3f4a46]">{[data.customer.phone, data.customer.email].filter(Boolean).join(" | ")}</p>
          <p className="text-sm text-[#3f4a46]">{[data.customer.tin ? `TIN ${data.customer.tin}` : "", data.customer.vrn ? `VRN ${data.customer.vrn}` : ""].filter(Boolean).join("   ")}</p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:justify-self-end">
          {(
            [
              ["Number", d.number ?? "Draft"],
              ["Date", formatDate(d.issue_date)],
              d.type === "invoice" && d.due_date ? ["Due date", formatDate(d.due_date)] : null,
              d.type === "quotation" && d.valid_until ? ["Valid until", formatDate(d.valid_until)] : null,
              d.reference ? ["Your reference", d.reference] : null,
              data.source?.number ? [d.type === "credit_note" ? "For invoice" : "From", data.source.number] : null,
              data.project ? ["Project", data.project.name] : null,
            ].filter(Boolean) as [string, string][]
          ).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[#55625e]">{k}</dt>
              <dd className="text-right font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {d.subject ? <p className="mt-5 font-semibold">{d.subject}</p> : null}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="bg-[#0f3d34] text-left text-xs text-white">
              <th className="px-2 py-2">#</th>
              <th className="px-2 py-2">Description</th>
              <th className="px-2 py-2 text-right">Qty</th>
              <th className="px-2 py-2">Unit</th>
              {!isDN ? (
                <>
                  <th className="px-2 py-2 text-right">Unit price</th>
                  <th className="px-2 py-2 text-right">Disc.</th>
                  <th className="px-2 py-2 text-right">VAT</th>
                  <th className="px-2 py-2 text-right">Amount ({cur})</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l, i) => (
              <tr key={i} className="odd:bg-white even:bg-[#f4f3ee]">
                <td className="px-2 py-2 align-top">{i + 1}</td>
                <td className="px-2 py-2 align-top">{l.description}</td>
                <td className="px-2 py-2 text-right align-top tabular-nums">{Number(l.quantity).toLocaleString("en-TZ")}</td>
                <td className="px-2 py-2 align-top">{l.unit}</td>
                {!isDN ? (
                  <>
                    <td className="px-2 py-2 text-right align-top tabular-nums">{Number(l.unit_price).toLocaleString("en-TZ", { minimumFractionDigits: 2 })}</td>
                    <td className="px-2 py-2 text-right align-top">{Number(l.discount_pct) ? `${Number(l.discount_pct)}%` : ""}</td>
                    <td className="px-2 py-2 text-right align-top">{Number(l.vat_rate)}%</td>
                    <td className="px-2 py-2 text-right align-top tabular-nums">{Number(d.prices_include_vat ? l.line_total : l.line_net).toLocaleString("en-TZ", { minimumFractionDigits: 2 })}</td>
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!isDN ? (
        <dl className="mt-4 ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 rounded-lg bg-[#f4f3ee] p-4 text-sm">
          <dt>Subtotal</dt>
          <dd className="text-right tabular-nums">{money(d.subtotal, cur)}</dd>
          {Number(d.discount_total) > 0 ? (
            <>
              <dt>Discount</dt>
              <dd className="text-right tabular-nums">- {money(d.discount_total, cur)}</dd>
            </>
          ) : null}
          <dt>VAT</dt>
          <dd className="text-right tabular-nums">{money(d.vat_total, cur)}</dd>
          <dt className="font-bold text-[#0f3d34]">Total</dt>
          <dd className="text-right font-bold text-[#0f3d34] tabular-nums">{money(d.total, cur)}</dd>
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
        {d.notes ? (
          <section>
            <p className="text-xs font-semibold tracking-wide text-[#0f5c4d] uppercase">Notes</p>
            <p className="whitespace-pre-line">{d.notes}</p>
          </section>
        ) : null}
        {d.terms ? (
          <section>
            <p className="text-xs font-semibold tracking-wide text-[#0f5c4d] uppercase">Terms</p>
            <p className="whitespace-pre-line">{d.terms}</p>
          </section>
        ) : null}
        {d.status === "void" ? <p className="font-semibold text-[#8a1c12]">This document is void{d.void_reason ? `: ${d.void_reason}` : "."}</p> : null}
      </div>
    </article>
  );
}
