"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "@/lib/sales";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (v: number) => (Math.abs(v) >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}K` : String(Math.round(v)));
const axis = { stroke: "var(--muted-foreground)", fontSize: 12 };

function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden="true" />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{money(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

/** Money in (confirmed payments) and money out (approved expenses) per month, TZS. */
export function MoneyInOutChart({ months }: { months: { month: string; money_in: number; money_out: number }[] }) {
  const data = months.map((m) => ({ label: `${MONTHS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(2, 4)}`, in: Number(m.money_in), out: Number(m.money_out) }));
  return (
    <div className="h-72 w-full" role="img" aria-label="Money in and money out by month">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} />
          <YAxis tickFormatter={short} tickLine={false} axisLine={false} tick={axis} width={48} />
          <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 13 }} />
          <Bar name="Money in" dataKey="in" fill="var(--chart-in)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar name="Money out" dataKey="out" fill="var(--chart-out)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One measure across items as horizontal bars (outstanding by project, aging buckets), TZS. */
export function HBars({ items, label, emphasizeLast = false }: { items: { name: string; value: number }[]; label: string; emphasizeLast?: boolean }) {
  if (!items.length) return <p className="py-8 text-center text-sm text-muted-foreground">Nothing owed.</p>;
  return (
    <div className="w-full" style={{ height: Math.max(120, items.length * 40 + 24) }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={items} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" tickFormatter={short} tickLine={false} axisLine={false} tick={axis} />
          <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} tick={axis} width={96} />
          <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
          <Bar name={label} dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={20}>
            {items.map((it, i) => (
              <Cell key={it.name} fill={emphasizeLast && i === items.length - 1 ? "var(--chart-out)" : "var(--chart-in)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
