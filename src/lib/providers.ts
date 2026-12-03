import type { AccountProvider } from "@/types/database";

/**
 * Single source of truth for account providers: the order they appear in
 * pickers and filters, their display names, and their self-hosted logos.
 * Logos live in `public/providers/` because the CSP only allows same-origin images.
 */
export const ACCOUNT_PROVIDERS = [
  "github",
  "supabase",
  "vercel",
  "paystack",
  "resend",
  "gmail",
  "gcp",
  "openai",
  "anthropic",
  "domain",
  "other",
] as const satisfies readonly AccountProvider[];

export interface ProviderMeta {
  label: string;
  /** Path under `public/`, or null when the provider has no brand mark. */
  logo: string | null;
}

export const PROVIDER_META: Record<AccountProvider, ProviderMeta> = {
  github: { label: "GitHub", logo: "/providers/github.svg" },
  supabase: { label: "Supabase", logo: "/providers/supabase.svg" },
  vercel: { label: "Vercel", logo: "/providers/vercel.svg" },
  paystack: { label: "Paystack", logo: "/providers/paystack.svg" },
  resend: { label: "Resend", logo: "/providers/resend.svg" },
  gmail: { label: "Gmail API", logo: "/providers/gmail.svg" },
  gcp: { label: "Google Cloud", logo: "/providers/gcp.svg" },
  openai: { label: "OpenAI", logo: "/providers/openai.svg" },
  anthropic: { label: "Anthropic", logo: "/providers/anthropic.svg" },
  domain: { label: "Domain", logo: null },
  other: { label: "Other", logo: null },
};

export function isAccountProvider(value: string): value is AccountProvider {
  return Object.hasOwn(PROVIDER_META, value);
}

/** Display name for a provider; unknown strings are returned unchanged. */
export function providerLabel(provider: string): string {
  return isAccountProvider(provider) ? PROVIDER_META[provider].label : provider;
}
