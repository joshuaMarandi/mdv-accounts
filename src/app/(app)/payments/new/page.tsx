import { PageHeader } from "@/components/shell/page-title";
import { PaymentForm } from "@/components/payments/payment-form";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

/** Record money received. Opened from an invoice or a customer, they are filled in. */
export default async function NewPaymentPage({ searchParams }: PageProps<"/payments/new">) {
  const session = await requirePermission("payments.received", "create");
  const sp = await searchParams;
  const supabase = await createClient();
  const invoiceId = typeof sp.invoice === "string" ? sp.invoice : null;
  const [{ data: customers }, { data: accounts }, inv] = await Promise.all([
    supabase.from("customers").select("id, name, currency, email").is("deleted_at", null).order("name").limit(5000),
    supabase.from("money_accounts").select("id, name, kind, currency, number, is_default").is("deleted_at", null).eq("active", true).order("is_default", { ascending: false }).order("name"),
    invoiceId ? supabase.from("documents").select("customer_id").eq("id", invoiceId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const presetCustomer = (inv.data as { customer_id: string } | null)?.customer_id ?? (typeof sp.customer === "string" ? sp.customer : null);
  return (
    <>
      <PageHeader title="Record payment" description="Money received. It pays the customer's open invoices, oldest first unless you change the amounts; the rest stays as credit." />
      <PaymentForm
        customers={(customers ?? []) as { id: string; name: string; currency: string; email: string | null }[]}
        accounts={(accounts ?? []) as { id: string; name: string; kind: string; currency: string; number: string | null; is_default: boolean }[]}
        projects={session.projects}
        presetCustomer={presetCustomer}
        presetInvoice={invoiceId}
        canConfirm={session.can("payments.received", "edit")}
      />
    </>
  );
}
