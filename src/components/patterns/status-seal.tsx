/**
 * Rubber-stamp seal for a request document: APPROVED (green), SUBMITTED (charcoal) or REJECTED (red).
 * Drawn as vector art so it stays sharp when printed or saved as PDF: an outer double ring with
 * "MDV Accounts" along the top and "Official record" along the bottom, stars at the sides, and the
 * status on an angled banner across the middle with the date below it.
 */
const TONES = {
  approved: { color: "#0f7a3c", word: "APPROVED" },
  submitted: { color: "#3a3d3c", word: "SUBMITTED" },
  rejected: { color: "#c0141c", word: "REJECTED" },
} as const;

export type SealStatus = keyof typeof TONES;

/** The seal a status shows in the app (never on the printed document). */
export function sealFor(status: string): SealStatus | null {
  if (["approved", "completed", "accepted", "paid", "applied", "delivered"].includes(status)) return "approved";
  if (["rejected", "declined", "void"].includes(status)) return "rejected";
  if (["submitted", "sent", "issued", "partly_paid", "approved_fm", "awaiting_ceo"].includes(status)) return "submitted";
  return null;
}

function Star({ cx, cy, r, color }: { cx: number; cy: number; r: number; color: string }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
  return <polygon points={pts} fill={color} />;
}

/**
 * `word` is the document's real status in its exact words (Accepted, Paid, Partially paid ...); without it
 * the tone's own word is used. Colour: green done, red rejected, charcoal waiting.
 */
export function StatusSeal({ status, word: ownWord, date, className }: { status: SealStatus; word?: string; date?: string | null; className?: string }) {
  const { color } = TONES[status];
  const word = (ownWord ?? TONES[status].word).toUpperCase();
  const id = `seal-${status}-${word.replace(/\W+/g, "")}`;
  // Long words get a smaller banner font so they fit.
  const wordSize = word.length > 12 ? 15 : word.length > 10 ? 17 : word.length > 8 ? 20 : 23;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label={word} className={className} style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}>
      <defs>
        {/* Top text runs clockwise (letters face out); bottom text runs anticlockwise so it reads upright. */}
        <path id={`${id}-top`} d="M 31,100 A 69,69 0 0 1 169,100" />
        <path id={`${id}-bottom`} d="M 21,100 A 79,79 0 0 0 179,100" />
        {/* Worn ink: small gaps scattered over the stamp. */}
        <filter id={`${id}-worn`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5 3.9" result="mask" />
          <feComposite in="SourceGraphic" in2="mask" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id}-worn)`}>
        <circle cx="100" cy="100" r="95" fill="none" stroke={color} strokeWidth="5" />
        <circle cx="100" cy="100" r="87" fill="none" stroke={color} strokeWidth="1.6" />
        <circle cx="100" cy="100" r="55" fill="none" stroke={color} strokeWidth="1.6" />
        <circle cx="100" cy="100" r="50" fill="none" stroke={color} strokeWidth="1" />
        <text fill={color} fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900" fontSize="11.5" letterSpacing="0.8">
          <textPath href={`#${id}-top`} startOffset="50%" textAnchor="middle">
            MDV ACCOUNTS
          </textPath>
        </text>
        <text fill={color} fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900" fontSize="11.5" letterSpacing="1.2">
          <textPath href={`#${id}-bottom`} startOffset="50%" textAnchor="middle">
            OFFICIAL RECORD
          </textPath>
        </text>
        <Star cx={19} cy={100} r={6} color={color} />
        <Star cx={181} cy={100} r={6} color={color} />
        <Star cx={84} cy={66} r={4.5} color={color} />
        <Star cx={100} cy={61} r={5.5} color={color} />
        <Star cx={116} cy={66} r={4.5} color={color} />
        <g transform="rotate(-14 100 100)">
          <rect x="16" y="84" width="168" height="34" rx="5" fill={color} />
          <rect x="20" y="88" width="160" height="26" rx="3" fill="none" stroke="#ffffff" strokeWidth="1.3" />
          <text x="100" y="108.5" textAnchor="middle" fill="#ffffff" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900" fontSize={wordSize} letterSpacing="1.5">
            {word}
          </text>
        </g>
        {date ? (
          <text x="100" y="138" textAnchor="middle" fill={color} fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="9.5" letterSpacing="0.5">
            {date}
          </text>
        ) : null}
      </g>
    </svg>
  );
}
