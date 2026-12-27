import { cn } from "@/lib/utils";

/**
 * The app logo: the MDV letters with the yellow line under the whole word, and "Accounts" set inside the
 * same tile in spaced capitals. Inline SVG so the word uses the app font (DM Sans). Height sets the size;
 * the width follows (7 : 4).
 */
export function AccountsLogo({ className, title = "MDV Accounts" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 112 64" role="img" aria-label={title} className={cn("h-10 w-auto shrink-0", className)}>
      <rect width="112" height="64" rx="12" fill="#0f3d34" />
      <rect x="0.75" y="0.75" width="110.5" height="62.5" rx="11.25" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1.5" />
      <g transform="translate(23.5 -12)" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M9 40V22l6.5 10L22 22v18" />
        <path d="M28 22h3.5a8.5 9 0 0 1 0 18H28z" />
        <path d="M44 22l6 18 6-18" />
      </g>
      <rect x="30.5" y="32.5" width="51" height="3.5" rx="1.75" fill="#f2b632" />
      <text x="57.3" y="53" textAnchor="middle" fill="#ffffff" fontSize="10.5" fontWeight="700" letterSpacing="2.6" style={{ fontFamily: "inherit" }}>
        ACCOUNTS
      </text>
    </svg>
  );
}
