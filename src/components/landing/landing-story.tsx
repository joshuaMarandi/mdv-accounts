"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, FileSignature, FileText, Plug, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Ledger3D } from "./ledger-3d";

type Sample = { title: string; columns: string[]; rows: string[][] };
type Chapter = { tag: string; title: string; body: string; points: string[]; icon: React.ComponentType<{ className?: string }>; sample?: Sample };

const CHAPTERS: Chapter[] = [
  {
    tag: "Quotation",
    title: "From quotation to invoice in one click",
    body: "Price the job, send the proforma, and when the customer says yes it becomes the invoice and the delivery note: same lines, linked both ways.",
    points: ["Proforma and quotation", "Invoice from accepted lines", "Delivery note with signature", "Numbers that never repeat"],
    icon: FileSignature,
    sample: { title: "QT-2026-0031 · Kahama Mining", columns: ["Item", "Qty", "TZS"], rows: [["FMS Business, 12 months", "1", "3,600,000"], ["Extra vehicles", "10", "650,000"], ["Total", "", "4,250,000"]] },
  },
  {
    tag: "Invoice",
    title: "Invoices that send themselves",
    body: "PDF on the MDV letterhead, emailed with a link and an SMS, reminders before and after the due date, and a page where the customer sees the balance.",
    points: ["Email, SMS and PDF", "Automatic reminders", "Customer view link", "Recurring for packages"],
    icon: FileText,
  },
  {
    tag: "Payment",
    title: "Payments, advances and balances, worked out",
    body: "Record M-Pesa, bank or cash. Advances wait as credit for the next invoice, part payments leave the right balance, and receipts go out on their own.",
    points: ["Advance and part payment", "Outstanding by itself", "Receipts emailed", "Aging per customer"],
    icon: Wallet,
    sample: { title: "Kahama Mining · statement", columns: ["Date", "Entry", "Balance"], rows: [["02 Nov", "INV-2026-0042", "4,250,000"], ["05 Nov", "M-Pesa payment", "2,250,000"], ["19 Nov", "Bank transfer", "0"]] },
  },
  {
    tag: "Funds",
    title: "Every project's money at a glance",
    body: "FMS, Dereva Kiganjani, Ukaguzi Magari and MDV general: money in, money out, budget left and what customers still owe, by month.",
    points: ["Income and expenses", "Budgets with warnings", "Reports to Excel and PDF", "VAT summary"],
    icon: BarChart3,
  },
  {
    tag: "Connected",
    title: "Connected to every MDV app",
    body: "The apps record their sales through one secure API; MDV Accounts invoices them, collects, and tells each app when a customer has paid.",
    points: ["One API key per app", "Webhooks back to the app", "Subscriptions invoiced on time", "Works alone too"],
    icon: Plug,
  },
];

function SampleCard({ sample, on }: { sample: Sample; on: boolean }) {
  return (
    <div aria-hidden={!on} className={cn("absolute right-2 bottom-2 left-2 transition-all duration-500 md:right-6 md:bottom-6 md:left-auto md:w-80", on ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0")}>
      <div className="overflow-hidden rounded-xl border border-white/20 bg-[#0b2e27]/55 text-white shadow-[0_18px_40px_-20px_rgba(0,0,0,0.8)] backdrop-blur-md">
        <div className="flex items-center gap-2 border-b border-white/15 px-3 py-2">
          <span className="flex gap-1" aria-hidden="true">
            <span className="size-2 rounded-full bg-[#d98b1f]" />
            <span className="size-2 rounded-full bg-white/40" />
            <span className="size-2 rounded-full bg-white/40" />
          </span>
          <span className="truncate text-xs font-semibold tracking-wide text-white/90">{sample.title}</span>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="text-[10px] tracking-wide text-[#7fc3b2] uppercase">
            <tr>
              {sample.columns.map((c, i) => (
                <th key={c} scope="col" className={cn("px-3 py-1.5 font-semibold", i === sample.columns.length - 1 && "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {sample.rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, k) => (
                  <td key={k} className={cn("px-3 py-1.5", k === 0 ? "font-semibold" : "text-white/85", k === r.length - 1 && "text-right tabular-nums")}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Still picture for screens without WebGL: a CSS invoice stack in the brand colours. */
function StaticLedger() {
  return (
    <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
      <div className="relative h-64 w-48">
        {[3, 2, 1, 0].map((i) => (
          <div key={i} className="absolute inset-0 rounded-lg border border-black/10 bg-[#fbfaf6] shadow-xl" style={{ transform: `translate(${i * 6}px, ${i * 6}px) rotate(${i * 2 - 3}deg)` }}>
            {i === 0 ? (
              <>
                <div className="h-10 rounded-t-lg bg-[#0f3d34] px-3 pt-2.5 text-sm font-bold text-white">INVOICE</div>
                <div className="mx-3 mt-3 h-1 w-10 bg-[#d98b1f]" />
                <div className="space-y-2 p-3">
                  {Array.from({ length: 6 }, (_, k) => (
                    <div key={k} className="h-2 rounded bg-[#c9cdc6]" />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The landing scroll story: the 3D ledger stays pinned while the chapters move past. */
export function LandingStory() {
  const section = React.useRef<HTMLElement>(null);
  const progress = React.useRef(0);
  const chapter = React.useRef(0);
  const [active, setActive] = React.useState(0);
  const total = CHAPTERS.length + 1;

  React.useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = section.current;
      if (!el) return;
      const run = el.offsetHeight - window.innerHeight;
      const p = run > 0 ? Math.min(1, Math.max(0, -el.getBoundingClientRect().top / run)) : 0;
      progress.current = p;
      const step = Math.min(total - 1, Math.floor(p * total * 0.999));
      chapter.current = step;
      setActive((s) => (s === step ? s : step));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [total]);

  const goTo = (i: number) => {
    const el = section.current;
    if (!el) return;
    const run = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + (run * (i + 0.5)) / total, behavior: "smooth" });
  };

  return (
    <section ref={section} aria-label="MDV Accounts" className="relative text-[#e6efec]" style={{ height: `${total * 90 + 10}svh` }}>
      <div className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden">
        <div className="relative mx-auto grid h-full max-w-6xl grid-cols-1 grid-rows-[minmax(0,42%)_minmax(0,1fr)] gap-2 px-4 md:grid-cols-2 md:grid-rows-1 md:items-center md:gap-8 md:px-6">
          <div className="relative order-first h-full min-h-0 min-w-0 md:order-last md:h-[min(80%,560px)]">
            <Ledger3D progress={progress} chapter={chapter} className="h-full w-full" fallback={<StaticLedger />} />
            {CHAPTERS.map((c, i) => (c.sample ? <SampleCard key={c.tag} sample={c.sample} on={active === i + 1} /> : null))}
          </div>
          <div className="relative min-h-0 min-w-0 md:h-[min(80%,560px)]">
            {[0, ...CHAPTERS.map((_, i) => i + 1)].map((i) => {
              const on = active === i;
              return (
                <div key={i} aria-hidden={!on} className={cn("absolute inset-0 flex flex-col justify-start transition-all duration-500 ease-out md:justify-center", on ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0")}>
                  {i === 0 ? (
                    <div>
                      <p className="inline-flex items-center gap-2 rounded-full bg-[#d98b1f] px-3 py-1 text-xs font-semibold tracking-wide text-[#2a1b00] uppercase">
                        <span className="size-1.5 rounded-full bg-[#2a1b00]" aria-hidden="true" /> MDV Accounts
                      </p>
                      <h1 className="mt-4 text-3xl leading-tight font-semibold text-white md:text-5xl">Every shilling of MDV, in one ledger.</h1>
                      <p className="mt-4 max-w-xl text-base leading-relaxed opacity-90 md:text-lg">Quotations, invoices, delivery notes, payments and project funds for FMS, Dereva Kiganjani, Ukaguzi Magari and every MDV business.</p>
                      <div className="mt-6 flex flex-wrap gap-3">
                        <Button asChild size="lg" className="h-12 bg-[#d98b1f] px-6 text-base text-[#2a1b00] shadow-[0_4px_0_0_#8a5410] hover:bg-[#e69c33] active:translate-y-[4px] active:shadow-none">
                          <Link href="/login" tabIndex={on ? 0 : -1}>
                            Sign in <ArrowRight />
                          </Link>
                        </Button>
                        <Button size="lg" variant="outline" className="h-12 border-white/40 bg-transparent px-6 text-base text-white hover:bg-[#1b5a4c] hover:text-white" onClick={() => goTo(1)} tabIndex={on ? 0 : -1}>
                          See how it works
                        </Button>
                      </div>
                    </div>
                  ) : (
                    (() => {
                      const c = CHAPTERS[i - 1]!;
                      return (
                        <div>
                          <p className="flex items-center gap-3 text-sm font-semibold tracking-wide text-[#7fc3b2] uppercase">
                            <span className="flex size-10 items-center justify-center rounded-xl bg-[#d98b1f] text-[#2a1b00]">
                              <c.icon className="size-5" />
                            </span>
                            <span className="tabular-nums">0{i}</span>
                            <span>{c.tag}</span>
                          </p>
                          <h2 className="mt-4 text-3xl leading-tight font-semibold text-white md:text-4xl">{c.title}</h2>
                          <p className="mt-3 max-w-lg text-base leading-relaxed opacity-90">{c.body}</p>
                          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
                            {c.points.map((pt) => (
                              <li key={pt} className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm">
                                <span className="size-1.5 shrink-0 rounded-full bg-[#d98b1f]" aria-hidden="true" /> {pt}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })()
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <nav aria-label="Chapters" className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
          {[0, ...CHAPTERS.map((_, i) => i + 1)].map((i) => (
            <button key={i} type="button" onClick={() => goTo(i)} aria-label={i === 0 ? "Start" : CHAPTERS[i - 1]!.tag} aria-current={active === i} className={cn("h-2 rounded-full transition-all", active === i ? "w-6 bg-[#d98b1f]" : "w-2 bg-white/35 hover:bg-white/60")} />
          ))}
        </nav>
      </div>
    </section>
  );
}
