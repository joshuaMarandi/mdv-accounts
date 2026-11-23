import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { CustomerForm, EMPTY_CUSTOMER } from "../customer-form";

export default async function NewCustomerPage() {
  await requirePermission("catalog.customers", "create");
  return (
    <>
      <PageHeader title="New customer" />
      <CustomerForm id={null} initial={EMPTY_CUSTOMER} cancelHref="/customers" />
    </>
  );
}
