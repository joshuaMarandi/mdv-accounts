import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { CompanyForm } from "./company-form";
import { LogoField } from "./logo-field";
import { DocumentSettingsForm, type DocSettings } from "./document-settings";
import { createClient } from "@/lib/supabase/server";

export default async function CompanyPage() {
  const session = await requirePermission("settings.company", "view");
  const c = session.company!;
  const { data: raw } = await (await createClient()).rpc("company_settings");
  const st = (raw ?? {}) as Partial<DocSettings> & { terms?: Partial<DocSettings["terms"]>; prefixes?: Partial<DocSettings["prefixes"]> };
  const docSettings: DocSettings = {
    payment_details: st.payment_details ?? "",
    terms: { quotation: "", invoice: "", delivery_note: "", credit_note: "", ...(st.terms ?? {}) },
    prefixes: { quotation: "QT", invoice: "INV", delivery_note: "DN", credit_note: "CN", receipt: "RC", ...(st.prefixes ?? {}) },
    quotation_valid_days: Number(st.quotation_valid_days ?? 30),
    expense_approval_limit: Number(st.expense_approval_limit ?? 1000000),
  };
  return (
    <>
      <PageHeader title="Company details" description="Printed on every quotation, invoice, delivery note and receipt." />
      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>Printed at the top of every document and shown in every email.</CardDescription>
        </CardHeader>
        <CardContent>
          <LogoField companyId={c.id} logoUrl={c.logo_url} canEdit={session.can("settings.company", "edit")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Letterhead</CardTitle>
          <CardDescription>The registered name, TIN and VRN appear on tax invoices; phone and email tell customers whom to contact.</CardDescription>
        </CardHeader>
        <CardContent>
          <CompanyForm
            id={c.id}
            canEdit={session.can("settings.company", "edit")}
            initial={{
              name: c.name,
              legal_name: c.legal_name ?? "",
              tin: c.tin ?? "",
              vrn: c.vrn ?? "",
              address: c.address ?? "",
              city: c.city ?? "",
              country: c.country ?? "Tanzania",
              phone: c.phone ?? "",
              email: c.email ?? "",
              website: c.website ?? "",
              base_currency: (c.base_currency as "TZS" | "USD") ?? "TZS",
              vat_rate: Number(c.vat_rate ?? 18),
              vat_enabled: c.vat_enabled ?? true,
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <CardDescription>Payment details and terms and conditions printed on documents, number prefixes, and the expense approval limit.</CardDescription>
        </CardHeader>
        <CardContent>
          <DocumentSettingsForm initial={docSettings} canEdit={session.can("settings.company", "edit")} />
        </CardContent>
      </Card>
    </>
  );
}
