import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TiltCard } from "./tilt-card";
import { SYSTEM_NAME } from "@/lib/branding";
import { companyDisplayName } from "@/lib/owner-name";

/**
 * Sign-in pages: the brand green with faint ledger lines, the message on the left, a raised card with
 * the form on the right (stacked on phones). Flat colours, no gradients, as on the landing page.
 */
export async function AuthShell({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  const OWNER_NAME = await companyDisplayName();
  return (
    <main className="relative min-h-svh bg-[#0f3d34] text-white">
      <div
        className="absolute inset-0 opacity-[0.07]"
        aria-hidden="true"
        style={{ backgroundImage: "repeating-linear-gradient(0deg, #ffffff 0 1px, transparent 1px 32px), repeating-linear-gradient(90deg, #ffffff 0 1px, transparent 1px 160px)" }}
      />
      <div className="relative z-10 flex min-h-svh flex-col px-4 md:px-8">
        <header className="mx-auto flex h-20 w-full max-w-5xl items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG mark */}
            <img src="/brand/mdv-mark.svg" alt="" className="size-10 rounded-lg ring-1 ring-white/20" />
            <span className="leading-tight">
              <span className="block text-lg font-semibold">{SYSTEM_NAME}</span>
              <span className="block text-xs text-white/75">{OWNER_NAME}</span>
            </span>
          </Link>
          <Link href="/" className="flex h-11 items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 text-sm font-medium transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none">
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to home
          </Link>
        </header>
        <div className="flex flex-1 items-end justify-center pb-6 md:items-center md:pb-10">
          <div className="mx-auto grid w-full max-w-5xl items-center gap-8 md:grid-cols-2">
            <div className="hidden md:block">
              <p className="inline-flex items-center gap-2 rounded-full bg-[#d98b1f] px-3 py-1 text-xs font-semibold tracking-wide text-[#2a1b00] uppercase">
                <span className="size-1.5 rounded-full bg-[#2a1b00]" aria-hidden="true" />
                MDV finance
              </p>
              <h2 className="mt-4 text-4xl leading-tight font-semibold">Every shilling, every project, in one place.</h2>
              <p className="mt-4 max-w-md text-white/85">Quotations, invoices, delivery notes, payments and project funds for FMS, Dereva Kiganjani, Ukaguzi Magari and the rest of MDV.</p>
            </div>
            <TiltCard className="w-full p-6 md:ml-auto md:max-w-md md:p-8">
              <p className="text-sm font-medium text-[#0f5c4d]">
                {SYSTEM_NAME} <span className="font-normal text-[#3f4a46]">· {OWNER_NAME}</span>
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#17211e]">{title}</h1>
              {description ? <p className="mt-1 text-sm text-[#3f4a46]">{description}</p> : null}
              <div className="mt-6">{children}</div>
              <p className="mt-6 border-t border-[#0f3d34]/10 pt-4 text-xs text-[#3f4a46]">Accounts are made by the MDV director. Ask them for an invitation.</p>
            </TiltCard>
          </div>
        </div>
      </div>
    </main>
  );
}
