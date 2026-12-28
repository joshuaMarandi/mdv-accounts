import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { NewPaymentAccount, PaymentAccountsTable, type PaymentAccount } from "./accounts";

/**
 * The accounts money is received into (bank, mobile money, cash). Recording a payment lists the active
 * ones, with the default chosen already. An account with payments can only be deactivated.
 */
export default async function PaymentAccountsPage() {
  const session = await requirePermission("settings.payment_accounts", "view");
  const supabase = await createClient();
  const { data } = await supabase
    .from("money_accounts")
    .select("id, name, kind, account_name, number, currency, active, is_default")
    .is("deleted_at", null)
    .order("is_default", { ascending: false })
    .order("active", { ascending: false })
    .order("name");
  const rows = (data ?? []) as PaymentAccount[];
  return (
    <>
      <PageHeader
        title="Payment accounts"
        description="Where customers pay: bank accounts, mobile money and cash. Recording a payment lists the active accounts, with the default chosen already."
        actions={session.can("settings.payment_accounts", "create") ? <NewPaymentAccount /> : null}
      />
      <Card>
        <CardHeader>
          <CardTitle>Accounts</CardTitle>
          <CardDescription>An account that has payments cannot be removed. Deactivate it instead.</CardDescription>
        </CardHeader>
        <CardContent>
          <PaymentAccountsTable rows={rows} canEdit={session.can("settings.payment_accounts", "edit")} canDelete={session.can("settings.payment_accounts", "delete")} />
        </CardContent>
      </Card>
    </>
  );
}
