import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shell/page-title";
import { requirePermission } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/sales";
import { ProductDialog, type ProductRow } from "./product-dialog";

export default async function ProductsPage() {
  const session = await requirePermission("catalog.products", "view");
  const supabase = await createClient();
  const { data } = await supabase.from("products").select("id, code, name, description, unit, unit_price, currency, vat_rate, project_id, active").is("deleted_at", null).order("active", { ascending: false }).order("name");
  const projects = session.projects;
  const code = new Map(projects.map((p) => [p.id, p.code]));
  const canEdit = session.can("catalog.products", "edit");
  return (
    <>
      <PageHeader title="Products and services" description="What MDV sells, with its price and VAT; picked when making quotations and invoices." actions={session.can("catalog.products", "create") ? <ProductDialog projects={projects} /> : null} />
      <div className="page-card overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">VAT</TableHead>
              <TableHead />
              {canEdit ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {((data ?? []) as ProductRow[]).map((p) => (
              <TableRow key={p.id} className={p.active ? undefined : "opacity-60"}>
                <TableCell className="font-mono text-sm">{p.code ?? "-"}</TableCell>
                <TableCell>
                  <span className="font-medium">{p.name}</span>
                  {p.description ? <span className="block text-xs text-muted-foreground">{p.description}</span> : null}
                </TableCell>
                <TableCell>{p.project_id ? code.get(p.project_id) : "Any"}</TableCell>
                <TableCell>{p.unit}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(p.unit_price), p.currency)}</TableCell>
                <TableCell className="text-right tabular-nums">{Number(p.vat_rate)}%</TableCell>
                <TableCell>{p.active ? null : <Badge variant="secondary">Not offered</Badge>}</TableCell>
                {canEdit ? (
                  <TableCell>
                    <ProductDialog product={p} projects={projects} canDelete={session.can("catalog.products", "delete")} />
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
            {!data?.length ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  No products yet. Add what MDV sells, for example FMS packages.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
