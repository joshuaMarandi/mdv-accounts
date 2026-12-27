"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";

type Feed = { last: number | null; items: { id: number; message: string; href: string | null }[] };

const EVERY_MS = 20_000;

/**
 * Pop-ups about acceptances and approvals made by others: "Ali Accountant approved the expense ...",
 * "Arusha Movers Ltd accepted quotation QT-2026-0008". The server leaves out the signed-in user's own
 * actions, so nobody is told back what they just did (they see only "Done").
 */
export function ActivityToasts() {
  const router = useRouter();
  React.useEffect(() => {
    const supabase = createClient();
    let after: number | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function look() {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        const { data } = await supabase.rpc("activity_since", { p_after: after });
        const feed = data as Feed | null;
        if (feed && !stopped) {
          if (after !== null) {
            for (const it of feed.items) {
              toast(it.message, it.href ? { action: { label: "Open", onClick: () => router.push(it.href!) } } : undefined);
            }
          }
          after = feed.last ?? after ?? 0;
        }
      }
      timer = setTimeout(look, EVERY_MS);
    }
    void look();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [router]);
  return null;
}
