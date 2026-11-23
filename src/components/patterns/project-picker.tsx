"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL = "__all__";

/** Narrows a page to one project (kept in the address as ?project=). */
export function ProjectPicker({ projects, value }: { projects: { id: string; code: string; name: string }[]; value: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(v) => {
        const q = new URLSearchParams(params.toString());
        if (v === ALL) q.delete("project");
        else q.set("project", v);
        router.push(`${pathname}${q.size ? `?${q}` : ""}`);
      }}
    >
      <SelectTrigger className="h-10 w-56" aria-label="Project">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All projects</SelectItem>
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.code} · {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
