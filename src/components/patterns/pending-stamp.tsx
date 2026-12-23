import { t } from "@/i18n";

export type PendingStep = { step: string; label: string; kind: "verify" | "approve" };

/** Solid colours, one per kind, so the authoriser sees at a glance what is asked of them. */
const COLORS = { verify: "#1f5fbf", approve: "#c2410c" } as const;

/**
 * Rectangular stamp for the person a request waits on: "New request awaiting your verification" or
 * "... approval", in the lettering of the round status seal. Only that person sees it (others keep the
 * round seal), and it goes once they have acted.
 */
export function PendingStamp({ pending, className }: { pending: PendingStep; className?: string }) {
  const verify = pending.kind === "verify";
  const color = COLORS[pending.kind];
  const word = verify ? t("stamp.word_verification") : t("stamp.word_approval");
  const step = pending.label.length > 34 ? `${pending.label.slice(0, 33)}…` : pending.label;
  return (
    <svg
      viewBox="0 0 260 132"
      role="img"
      aria-label={verify ? t("stamp.awaiting_verification_full") : t("stamp.awaiting_approval_full")}
      className={className}
      style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
    >
      <rect x="2" y="2" width="256" height="128" rx="8" fill={color} />
      <rect x="9" y="9" width="242" height="114" rx="5" fill="none" stroke="#ffffff" strokeWidth="2.6" />
      <rect x="14" y="14" width="232" height="104" rx="3" fill="none" stroke="#ffffff" strokeWidth="1" />
      <g fill="#ffffff" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900" textAnchor="middle">
        <text x="130" y="36" fontSize="14" letterSpacing="3">
          {t("stamp.new_request").toUpperCase()}
        </text>
        <text x="130" y="58" fontSize="14" letterSpacing="1.5">
          {t("stamp.awaiting_your").toUpperCase()}
        </text>
        <text x="130" y="90" fontSize={word.length > 10 ? 22 : word.length > 8 ? 26 : 31} letterSpacing="1.5">
          {word.toUpperCase()}
        </text>
      </g>
      <line x1="34" y1="100" x2="226" y2="100" stroke="#ffffff" strokeWidth="1" opacity="0.8" />
      <text x="130" y="113" textAnchor="middle" fill="#ffffff" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="9.5" letterSpacing="0.5">
        {step}
      </text>
    </svg>
  );
}
