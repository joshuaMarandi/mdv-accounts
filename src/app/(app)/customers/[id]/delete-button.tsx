"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteCustomer } from "../actions";

export function DeleteCustomerButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      className="mt-2 text-danger hover:text-danger"
      onClick={async () => {
        if (!window.confirm(`Delete ${name}? Customers with documents are kept for the records.`)) return;
        const res = await deleteCustomer(id);
        if (!res.ok) return toast.error(res.error);
        toast.success("Customer deleted");
        router.push("/customers");
      }}
    >
      <Trash2 /> Delete customer
    </Button>
  );
}
