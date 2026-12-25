/**
 * The total card, the same everywhere (form, screen, PDF, email):
 *   Total, Discount (X%), Total after discount, VAT (0% or the company rate), Grand total.
 * Total - discount = total after discount; VAT = total after discount x rate; grand total = after + VAT.
 * The database works these out (recompute_document_totals); this reads them back, or works them out
 * in the form before saving.
 */
export type TotalCard = { total: number; discountPct: number; discount: number; afterDiscount: number; vatRate: number; vat: number; grand: number };

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pctText = (n: number) => new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 }).format(n);

/** Before saving: from the line amounts, the discount percent and the VAT rate. */
export function computeTotals(lineAmounts: number[], discountPct: number, vatRate: number): TotalCard {
  const total = r2(lineAmounts.reduce((s, n) => s + (Number(n) || 0), 0));
  const pct = Math.min(Math.max(Number(discountPct) || 0, 0), 100);
  const discount = r2((total * pct) / 100);
  const afterDiscount = r2(total - discount);
  const rate = Math.max(Number(vatRate) || 0, 0);
  const vat = r2((afterDiscount * rate) / 100);
  return { total, discountPct: pct, discount, afterDiscount, vatRate: rate, vat, grand: r2(afterDiscount + vat) };
}

/** From a saved document. Documents made before the total card (vat_rate empty) show their own figures. */
export function documentTotals(d: { subtotal: number | string; discount_total: number | string; vat_total: number | string; total: number | string; discount_pct?: number | string | null; vat_rate?: number | string | null }): TotalCard {
  const total = Number(d.subtotal) || 0;
  const discount = Number(d.discount_total) || 0;
  const afterDiscount = r2(total - discount);
  const vat = Number(d.vat_total) || 0;
  const discountPct = d.discount_pct !== null && d.discount_pct !== undefined && Number(d.discount_pct) > 0 ? Number(d.discount_pct) : total > 0 ? r2((discount / total) * 100) : 0;
  const vatRate = d.vat_rate !== null && d.vat_rate !== undefined ? Number(d.vat_rate) : afterDiscount > 0 ? Math.round((vat / afterDiscount) * 100) : 0;
  return { total, discountPct, discount, afterDiscount, vatRate, vat, grand: Number(d.total) || 0 };
}

/**
 * The five lines with their labels, in order. With a currency, it goes on the label ("Total (TZS)") and
 * the values are numbers only.
 */
export function totalLines(t: TotalCard, currency?: string): { label: string; value: number; minus?: boolean; strong?: boolean }[] {
  const c = currency ? ` (${currency})` : "";
  return [
    { label: `Total${c}`, value: t.total },
    { label: `Discount ${pctText(t.discountPct)}%${c}`, value: t.discount, minus: true },
    { label: `Total after discount${c}`, value: t.afterDiscount },
    { label: `VAT ${pctText(t.vatRate)}%${c}`, value: t.vat },
    { label: `Grand total${c}`, value: t.grand, strong: true },
  ];
}

/** A total card value: numbers only, two decimals ("7,000,000.00"). */
export function cardNumber(v: number) {
  return new Intl.NumberFormat("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0);
}
