import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { CustomerForm } from "../../customer-form";
import type { CustomerValues } from "../../actions";

export default async function EditCustomerPage({ params }: PageProps<"/customers/[id]/edit">) {
  await requirePermission("catalog.customers", "edit");
  const { id } = await params;
  const supabase = await createClient();
  const { data: c } = await supabase.from("customers").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const r = c as Record<string, string | number | null>;
  const s = (k: string) => (r[k] === null || r[k] === undefined ? "" : String(r[k]));
  const initial: CustomerValues = {
    kind: (s("kind") as "company" | "person") || "company",
    name: s("name"),
    tin: s("tin"),
    vrn: s("vrn"),
    email: s("email"),
    phone: s("phone"),
    address: s("address"),
    city: s("city"),
    country: s("country") || "Tanzania",
    currency: (s("currency") as "TZS" | "USD") || "TZS",
    terms_days: Number(r.terms_days ?? 30),
    credit_limit: s("credit_limit"),
    language: (s("language") as "en" | "sw") || "en",
    notes: s("notes"),
  };
  return (
    <>
      <PageHeader title={`Change ${initial.name}`} />
      <CustomerForm id={id} initial={initial} cancelHref={`/customers/${id}`} />
    </>
  );
}
