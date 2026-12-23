import { notFound, redirect } from "next/navigation";
import { isKind } from "@/lib/sales";

/** Drafts are changed in the side sheet on the document's page. */
export default async function EditDocumentPage({ params }: PageProps<"/sales/[kind]/[id]/edit">) {
  const { kind: slug, id } = await params;
  if (!isKind(slug)) notFound();
  redirect(`/sales/${slug}/${id}?edit=1`);
}
