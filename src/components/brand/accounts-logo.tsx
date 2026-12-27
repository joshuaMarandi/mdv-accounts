import { cn } from "@/lib/utils";

/**
 * The app logo: the MDV mark (the letters with the yellow line under the whole word) and, outside it,
 * the word "Accounts", centred on the mark. For dark backgrounds.
 * `markClassName` sizes the mark; `textClassName` hides the word (the collapsed menu).
 */
export function AccountsLogo({ className, markClassName, textClassName }: { className?: string; markClassName?: string; textClassName?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 64 64" aria-hidden="true" className={cn("size-10 shrink-0", markClassName)}>
        <rect width="64" height="64" rx="14" fill="#0f3d34" />
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="13.25" fill="none" stroke="#ffffff" strokeOpacity="0.2" strokeWidth="1.5" />
        <g fill="none" stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
          <path d="M9 40V22l6.5 10L22 22v18" />
          <path d="M28 22h3.5a8.5 9 0 0 1 0 18H28z" />
          <path d="M44 22l6 18 6-18" />
        </g>
        <rect x="7" y="45.5" width="51" height="4" rx="2" fill="#f2b632" />
      </svg>
      <span className={cn("text-xl leading-none font-semibold tracking-wide text-white", textClassName)}>Accounts</span>
      <span className="sr-only">MDV Accounts</span>
    </span>
  );
}
