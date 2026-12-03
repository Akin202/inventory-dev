import { useId } from "react";

type MarkVariant = "full" | "compact";

interface FlagIqMarkProps {
  /** "full" has the long pole from the brand lockup; "compact" suits icon sizes. */
  variant?: MarkVariant;
  className?: string;
  /** Accessible name. Ignored when `decorative` is set. */
  title?: string;
  /** Hide from assistive tech when adjacent text already names the brand. */
  decorative?: boolean;
}

const VIEW_BOX: Record<MarkVariant, string> = {
  full: "8 8 186 200",
  compact: "8 8 186 160",
};

const POLE_HEIGHT: Record<MarkVariant, number> = { full: 172, compact: 132 };
const TRACE_WIDTH: Record<MarkVariant, number> = { full: 3.6, compact: 4.4 };

const FLAG_PATH =
  "M21 37C40 26 70 26 95 35C115 42 130 49 150 46C170 43 180 38 188 36V131C175 140 160 146 140 144C120 142 105 133 85 134C60 135 40 142 21 148Z";

const TRACE_PATH =
  "M40 110V51H92M40 84H76V51M55 84V115.5M75 84V106.5M76 65.5H105L120 53M111 81L129 68H150.5M76 75H90L112 94H162.5M80 84L114 117H131.5";

const TERMINALS: ReadonlyArray<readonly [number, number]> = [
  [98, 50.5],
  [55.5, 121],
  [75, 112],
  [156, 67.5],
  [168, 94.5],
  [137, 121.5],
];

/**
 * Vector redraw of the FlagIQ flag (brand source: FlagIQ/brand/flagiq-logo.png).
 * Presentation attributes only, no `style`, so it renders under the nonce CSP.
 */
export function FlagIqMark({
  variant = "compact",
  className,
  title = "FlagIQ",
  decorative = false,
}: FlagIqMarkProps) {
  const gradientId = `flagiq-red-${useId().replace(/:/g, "")}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEW_BOX[variant]}
      className={className}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : title}
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="188" y1="36" x2="21" y2="148" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#DE1A2C" />
          <stop offset="0.55" stopColor="#C2101F" />
          <stop offset="1" stopColor="#A8081A" />
        </linearGradient>
      </defs>
      <circle cx="18" cy="20" r="7.5" fill="#141414" />
      <rect x="15" y="36" width="6" height={POLE_HEIGHT[variant]} rx="1.5" fill="#141414" />
      <path d={FLAG_PATH} fill={`url(#${gradientId})`} />
      <g
        fill="none"
        stroke="#fff"
        strokeWidth={TRACE_WIDTH[variant]}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={TRACE_PATH} />
        {TERMINALS.map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="5.5" />
        ))}
      </g>
      <circle cx="57" cy="68" r="6" fill="#fff" />
    </svg>
  );
}
