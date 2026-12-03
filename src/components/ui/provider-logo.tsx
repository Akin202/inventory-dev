import clsx from "clsx";
import { Box, Globe } from "lucide-react";
import { PROVIDER_META, isAccountProvider, providerLabel } from "@/lib/providers";

type ProviderLogoSize = "xs" | "sm" | "md" | "lg";

/**
 * Static class strings per size. No inline `style` anywhere in this file:
 * the production nonce CSP blocks style attributes (so no next/image either).
 */
const SIZES: Record<ProviderLogoSize, { tile: string; mark: string; px: number }> = {
  xs: { tile: "h-4 w-4 rounded-[5px]", mark: "h-[11px] w-[11px]", px: 11 },
  sm: { tile: "h-5 w-5 rounded-[6px]", mark: "h-[13px] w-[13px]", px: 13 },
  md: { tile: "h-7 w-7 rounded-[8px]", mark: "h-[18px] w-[18px]", px: 18 },
  lg: { tile: "h-10 w-10 rounded-[11px]", mark: "h-6 w-6", px: 24 },
};

interface ProviderLogoProps {
  provider: string;
  size?: ProviderLogoSize;
  className?: string;
}

/**
 * A provider's brand mark on a small white tile, so black marks (GitHub,
 * Vercel, OpenAI) and colour marks read the same on the glass surfaces.
 * Decorative: always render the provider name next to it.
 */
export function ProviderLogo({ provider, size = "sm", className }: ProviderLogoProps) {
  const { tile, mark, px } = SIZES[size];
  const logo = isAccountProvider(provider) ? PROVIDER_META[provider].logo : null;
  const iconClass = clsx(mark, "text-fg-muted");

  let content: React.ReactNode;
  if (logo) {
    // Plain <img>: next/image adds an inline style attribute, which the CSP blocks.
    // eslint-disable-next-line @next/next/no-img-element
    content = <img src={logo} alt="" width={px} height={px} className={clsx(mark, "object-contain")} draggable={false} />;
  } else if (provider === "domain") {
    content = <Globe className={iconClass} strokeWidth={2} />;
  } else {
    content = <Box className={iconClass} strokeWidth={2} />;
  }

  return (
    <span
      aria-hidden="true"
      data-provider={provider}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)]",
        tile,
        className,
      )}
    >
      {content}
    </span>
  );
}

interface ProviderBadgeProps {
  provider: string;
  /** Text after the logo; defaults to the provider's display name. */
  children?: React.ReactNode;
  className?: string;
}

/** Logo + name pill in the same shape as `Badge`. */
export function ProviderBadge({ provider, children, className }: ProviderBadgeProps) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/70 py-0.5 pl-0.5 pr-2.5 text-[11px] font-semibold text-fg",
        className,
      )}
    >
      <ProviderLogo provider={provider} size="xs" className="!rounded-full" />
      <span>{children ?? providerLabel(provider)}</span>
    </span>
  );
}
