"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/patterns/confirm-dialog";
import { deleteCustomer } from "../actions";

export function DeleteCustomerButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      title={`Delete ${name}?`}
      description="Customers with documents are kept for the records."
      confirmLabel="Delete customer"
      destructive
      trigger={
        <Button variant="ghost" className="mt-2 text-danger hover:text-danger">
          <Trash2 /> Delete customer
        </Button>
      }
      onConfirm={async () => {
        const res = await deleteCustomer(id);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Customer deleted.");
        router.push("/customers");
      }}
    />
  );
}
