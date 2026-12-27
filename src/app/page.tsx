import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LandingStory } from "@/components/landing/landing-story";
import { SYSTEM_NAME } from "@/lib/branding";
import { companyDisplayName } from "@/lib/owner-name";

const APPS = [
  { name: "FMS", line: "Fleet subscriptions, invoiced on schedule" },
  { name: "Dereva Kiganjani", line: "Driver services, recorded as they sell" },
  { name: "Ukaguzi Magari", line: "Inspections, invoiced and receipted" },
  { name: "MDV general", line: "Everything else, created by hand" },
];

/** Public landing page: the 3D ledger story on the brand green, the connected apps, then sign in. */
export default async function LandingPage() {
  const OWNER_NAME = await companyDisplayName();
  return (
    <div className="min-h-svh bg-[#0f3d34] text-white">
      <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#0f3d34]/90 backdrop-blur">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 md:px-6">
          <Link href="/" className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG mark */}
            <img src="/brand/mdv-mark.svg" alt="" className="size-9 rounded-lg ring-1 ring-white/20" />
            <span className="leading-tight">
              <span className="block text-lg font-semibold">{SYSTEM_NAME}</span>
              <span className="block text-xs text-white/75">{OWNER_NAME}</span>
            </span>
          </Link>
          <Button asChild className="h-10 bg-[#d98b1f] text-[#2a1b00] shadow-[0_3px_0_0_#8a5410] hover:bg-[#e69c33] active:translate-y-[3px] active:shadow-none">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </header>
      <main>
        <LandingStory />
        <section className="border-t border-white/10 bg-[#0b2e27]">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-6">
            <h2 className="text-2xl font-semibold md:text-3xl">One ledger for every MDV business</h2>
            <div className="mt-3 h-[3px] w-16 bg-[#d98b1f]" />
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {APPS.map((a) => (
                <li key={a.name} className="rounded-xl border border-white/15 bg-white/5 p-5">
                  <p className="font-semibold">{a.name}</p>
                  <p className="mt-1 text-sm text-white/75">{a.line}</p>
                </li>
              ))}
            </ul>
            <Button asChild size="lg" className="mt-10 h-12 bg-[#d98b1f] px-6 text-base text-[#2a1b00] shadow-[0_4px_0_0_#8a5410] hover:bg-[#e69c33] active:translate-y-[4px] active:shadow-none">
              <Link href="/login">
                Sign in to {SYSTEM_NAME} <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <footer className="border-t border-white/10 py-6 text-center text-sm text-white/60">{OWNER_NAME} · Dar es Salaam</footer>
    </div>
  );
}
