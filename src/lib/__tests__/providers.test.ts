import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_PROVIDERS, PROVIDER_META, isAccountProvider, providerLabel } from "@/lib/providers";
import { accountSchema } from "@/lib/validations/schemas";

const baseAccount = { label: "Ops mailbox", accountIdentifier: "ops@flagiq.org" };

describe("provider registry", () => {
  it("gives every provider in the list a display name", () => {
    for (const p of ACCOUNT_PROVIDERS) {
      expect(PROVIDER_META[p].label.length).toBeGreaterThan(0);
    }
    expect(Object.keys(PROVIDER_META).sort()).toEqual([...ACCOUNT_PROVIDERS].sort());
  });

  it("points every logo at a file that exists in public/", () => {
    for (const p of ACCOUNT_PROVIDERS) {
      const logo = PROVIDER_META[p].logo;
      if (logo === null) continue;
      expect(logo.startsWith("/providers/")).toBe(true);
      expect(existsSync(path.join(process.cwd(), "public", logo))).toBe(true);
    }
  });

  it("has a brand logo for each requested provider and none for domain/other", () => {
    for (const p of ["github", "supabase", "vercel", "paystack", "resend", "gcp", "openai", "anthropic", "gmail"] as const) {
      expect(PROVIDER_META[p].logo).not.toBeNull();
    }
    expect(PROVIDER_META.domain.logo).toBeNull();
    expect(PROVIDER_META.other.logo).toBeNull();
  });

  it("accepts gmail as an account provider in the form schema", () => {
    expect(accountSchema.safeParse({ ...baseAccount, provider: "gmail" }).success).toBe(true);
  });

  it("accepts exactly the providers in the shared list", () => {
    for (const p of ACCOUNT_PROVIDERS) {
      expect(accountSchema.safeParse({ ...baseAccount, provider: p }).success).toBe(true);
    }
    expect(accountSchema.safeParse({ ...baseAccount, provider: "stripe" }).success).toBe(false);
  });

  it("returns display names and passes unknown values through", () => {
    expect(providerLabel("gcp")).toBe("Google Cloud");
    expect(providerLabel("gmail")).toBe("Gmail API");
    expect(providerLabel("github")).toBe("GitHub");
    expect(providerLabel("mystery")).toBe("mystery");
    expect(isAccountProvider("toString")).toBe(false);
  });
});
