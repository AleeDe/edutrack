"use client";

/**
 * Decorative marks for the invoice: the status stamp and the authorising seal.
 *
 * Both are inline SVG rather than images so they stay crisp at any print DPI,
 * need no network fetch, and can inherit colour from the status.
 */

const STAMP_STYLES = {
  paid: {
    label: "Paid",
    color: "#059669", // emerald-600
    note: "RECEIVED WITH THANKS",
  },
  partial: {
    label: "Partial",
    color: "#d97706", // amber-600
    note: "PART PAYMENT RECEIVED",
  },
  unpaid: {
    label: "Unpaid",
    color: "#dc2626", // red-600
    note: "PAYMENT DUE",
  },
} as const;

export type StampKind = keyof typeof STAMP_STYLES;

/**
 * A rubber-stamp mark: double ruled border, the status word, and a small
 * caption. Slightly rotated and semi-transparent so it reads as ink pressed
 * onto the page rather than a UI badge.
 */
export function StatusStamp({ kind }: { kind: StampKind }) {
  const style = STAMP_STYLES[kind];

  return (
    <svg
      viewBox="0 0 240 110"
      className="h-full w-full"
      role="img"
      aria-label={`${style.label} stamp`}
    >
      <defs>
        {/* Speckle mask — breaks up the fill so the ink looks blotted. */}
        <filter id={`stamp-rough-${kind}`}>
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.85"
            numOctaves="3"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="2.2"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>

      <g
        filter={`url(#stamp-rough-${kind})`}
        stroke={style.color}
        fill="none"
        opacity="0.75"
      >
        <rect x="6" y="6" width="228" height="98" rx="8" strokeWidth="4" />
        <rect x="14" y="14" width="212" height="82" rx="5" strokeWidth="1.5" />

        <text
          x="120"
          y="60"
          textAnchor="middle"
          fontSize="38"
          fontWeight="900"
          letterSpacing="6"
          fill={style.color}
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {style.label.toUpperCase()}
        </text>

        <line x1="34" y1="72" x2="206" y2="72" strokeWidth="1" />

        <text
          x="120"
          y="87"
          textAnchor="middle"
          fontSize="10"
          letterSpacing="2.5"
          fill={style.color}
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {style.note}
        </text>
      </g>
    </svg>
  );
}

/**
 * Handwritten-style authorising signature.
 *
 * Deliberately illegible: a real signature is a practised scrawl, not the name
 * spelled out. This is one continuous cursive stroke with a large opening
 * loop, a tight run of undulations, and a long tail that sweeps back beneath
 * itself — the shape reads as "signed" without resolving into letters.
 *
 * Drawn as vector paths rather than set in a script font so it renders
 * identically everywhere: no webfont to load, and no silent fallback to a
 * generic serif on a machine that lacks the font.
 */
export function DigitalSignature({ name = "Ali" }: { name?: string }) {
  return (
    <svg
      viewBox="0 0 220 80"
      className="h-full w-full"
      role="img"
      aria-label={`${name} — authorised signature`}
    >
      <g
        fill="none"
        stroke="#1a3352"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Main stroke: opening loop, cursive run, trailing sweep. Drawn as
            one path so the line never visibly breaks. */}
        <path
          d="M18 60
             C14 46, 24 26, 38 18
             C48 12, 52 20, 46 32
             C40 44, 30 54, 32 62
             C34 68, 44 64, 52 54
             C58 46, 62 38, 66 44
             C69 49, 64 58, 68 61
             C72 64, 80 56, 86 46
             C90 39, 95 42, 94 50
             C93 57, 89 61, 93 63
             C98 65, 108 55, 116 44
             C121 37, 127 40, 125 48
             C123 55, 118 60, 123 62
             C129 64, 142 54, 154 44"
          strokeWidth="2.4"
        />

        {/* Tail sweeping out and looping back under the whole signature. */}
        <path
          d="M154 44
             C166 35, 182 34, 190 42
             C196 48, 190 56, 180 54
             C168 52, 150 58, 128 66
             C104 74, 70 74, 40 68"
          strokeWidth="1.9"
        />

        {/* A single detached dot, as left by a quick pen lift. */}
        <circle cx="104" cy="27" r="1.7" fill="#1a3352" stroke="none" />
      </g>
    </svg>
  );
}

/**
 * Circular authorising seal. Kept for reuse, but the invoice footer now uses
 * DigitalSignature instead.
 */
export function AuthorisedSeal({ instituteName }: { instituteName: string }) {
  // Long names would overflow the ring, so trim to something that fits.
  const ringText = instituteName.toUpperCase().slice(0, 34);

  return (
    <svg
      viewBox="0 0 130 130"
      className="h-full w-full"
      role="img"
      aria-label="Authorised seal"
    >
      <defs>
        <path
          id="seal-ring-path"
          d="M 65,65 m -46,0 a 46,46 0 1,1 92,0 a 46,46 0 1,1 -92,0"
          fill="none"
        />
      </defs>

      <g stroke="#1e3a5f" fill="none" opacity="0.7">
        {/* Scalloped outer edge, drawn as short ticks around the rim. */}
        {Array.from({ length: 48 }).map((_, i) => {
          const angle = (i / 48) * Math.PI * 2;
          const inner = 55;
          const outer = 60;
          return (
            <line
              key={i}
              x1={65 + Math.cos(angle) * inner}
              y1={65 + Math.sin(angle) * inner}
              x2={65 + Math.cos(angle) * outer}
              y2={65 + Math.sin(angle) * outer}
              strokeWidth="1.6"
            />
          );
        })}

        <circle cx="65" cy="65" r="55" strokeWidth="2.5" />
        <circle cx="65" cy="65" r="49" strokeWidth="1" />
        <circle cx="65" cy="65" r="33" strokeWidth="1.5" />

        {/* Institute name curved around the inner ring. */}
        <text
          fontSize="8.5"
          letterSpacing="1.6"
          fill="#1e3a5f"
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          fontWeight="700"
        >
          <textPath href="#seal-ring-path" startOffset="50%" textAnchor="middle">
            {ringText}
          </textPath>
        </text>

        <text
          x="65"
          y="61"
          textAnchor="middle"
          fontSize="13"
          fontWeight="900"
          letterSpacing="1"
          fill="#1e3a5f"
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          OFFICIAL
        </text>
        <text
          x="65"
          y="74"
          textAnchor="middle"
          fontSize="8"
          letterSpacing="2"
          fill="#1e3a5f"
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          ACCOUNTS
        </text>

        <line x1="42" y1="80" x2="88" y2="80" strokeWidth="0.8" />
      </g>
    </svg>
  );
}
