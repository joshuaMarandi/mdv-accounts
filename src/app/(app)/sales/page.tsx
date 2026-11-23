import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";

/** The Sales group opens its first page the user may view. */
export default async function SalesPage() {
  const session = await requireSession();
  const first = [["quotations", "sales.quotations"], ["invoices", "sales.invoices"], ["delivery-notes", "sales.delivery_notes"], ["credit-notes", "sales.credit_notes"]].find(([, r]) => session.can(r!, "view"));
  redirect(first ? `/sales/${first[0]}` : "/no-access?resource=sales");
}
