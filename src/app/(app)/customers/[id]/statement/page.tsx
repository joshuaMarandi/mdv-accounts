import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { docHref, money } from "@/lib/sales";
import { formatDate, todayISO } from "@/lib/utils";
import type { StatementRow } from "@/lib/data/payments";
import { StatementControls } from "./statement-controls";

const day = (v: unknown, fallback: string) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback);

/** A customer's statement of account between two dates, to download or email. */
export default async function StatementPage({ params, searchParams }: PageProps<"/customers/[id]/statement">) {
  await requirePermission("catalog.customers", "view");
  const { id } = await params;
  const sp = await searchParams;
  const today = todayISO();
  const from = day(sp.from, `${today.slice(0, 4)}-01-01`);
  const to = day(sp.to, today);
  const supabase = await createClient();
  const [{ data: c }, { data: rows }, { data: contacts }] = await Promise.all([
    supabase.from("customers").select("name, currency, email").eq("id", id).maybeSingle(),
    supabase.rpc("customer_statement", { p_customer: id, p_from: from, p_to: to }),
    supabase.from("customer_contacts").select("email").eq("customer_id", id).eq("is_billing", true),
  ]);
  if (!c) notFound();
  const cust = c as { name: string; currency: string; email: string | null };
  const list = (rows ?? []) as StatementRow[];
  const closing = list[list.length - 1]?.balance ?? 0;
  const emails = [...new Set([...((contacts ?? []) as { email: string | null }[]).map((x) => x.email), cust.email].filter(Boolean) as string[])];
  return (
    <>
      <PageHeader
        title={`Statement · ${cust.name}`}
        description={`${formatDate(from)} to ${formatDate(to)} · balance ${money(closing, cust.currency)}`}
        actions={
          <>
            <Button asChild variant="outline" className="h-10">
              <a href={`/api/statements/${id}?from=${from}&to=${to}`} target="_blank" rel="noopener">
                <Download /> PDF
              </a>
            </Button>
          </>
        }
      />
      <StatementControls customerId={id} from={from} to={to} emails={emails} />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Entry</TableHead>
              <TableHead>Number</TableHead>
              <TableHead>Details</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
              <TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((r, i) => (
              <TableRow key={i} className={r.kind === "opening" ? "bg-muted/50" : undefined}>
                <TableCell className="whitespace-nowrap">{formatDate(r.entry_date)}</TableCell>
                <TableCell className="capitalize">{r.kind === "opening" ? "" : r.kind.replace("_", " ")}</TableCell>
                <TableCell>
                  {r.ref_id && r.number ? (
                    <Link className="text-primary hover:underline" href={r.kind === "payment" ? `/payments/${r.ref_id}` : docHref({ id: r.ref_id, type: r.kind })}>
                      {r.number}
                    </Link>
                  ) : (
                    r.number ?? ""
                  )}
                </TableCell>
                <TableCell>{r.description}</TableCell>
                <TableCell className="text-right tabular-nums">{r.debit ? money(r.debit, cust.currency) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{r.credit ? money(r.credit, cust.currency) : ""}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{money(r.balance, cust.currency)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-right text-lg font-semibold text-primary">Balance due: {money(closing, cust.currency)}</p>
    </>
  );
}
