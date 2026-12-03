import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, generateNonce } from "@/lib/security/csp";

const SUPABASE_URL = "https://abcd1234.supabase.co";

function directives(csp: string): Map<string, string> {
  return new Map(
    csp
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...rest] = part.split(" ");
        return [name, rest.join(" ")] as const;
      }),
  );
}

describe("buildContentSecurityPolicy", () => {
  it("allows scripts and styles only by nonce, never unsafe-inline", () => {
    const csp = buildContentSecurityPolicy({ nonce: "abc123", supabaseUrl: SUPABASE_URL, isDev: false });
    const d = directives(csp);

    expect(d.get("script-src")).toContain("'nonce-abc123'");
    expect(d.get("script-src")).toContain("'strict-dynamic'");
    expect(d.get("style-src")).toContain("'nonce-abc123'");
    expect(csp).not.toContain("unsafe-inline");
  });

  it("omits unsafe-eval in production and adds it only in development", () => {
    const prod = buildContentSecurityPolicy({ nonce: "n", supabaseUrl: SUPABASE_URL, isDev: false });
    const dev = buildContentSecurityPolicy({ nonce: "n", supabaseUrl: SUPABASE_URL, isDev: true });

    expect(prod).not.toContain("unsafe-eval");
    expect(directives(dev).get("script-src")).toContain("'unsafe-eval'");
  });

  it("lets next dev's tooling inject styles in development without a style nonce", () => {
    // Browsers ignore 'unsafe-inline' when a nonce is present, so the dev
    // policy must drop the style nonce for the Next.js dev-tools badge to render.
    const dev = directives(
      buildContentSecurityPolicy({ nonce: "abc123", supabaseUrl: SUPABASE_URL, isDev: true }),
    );

    expect(dev.get("style-src")).toBe("'self' 'unsafe-inline'");
    expect(dev.get("script-src")).toContain("'nonce-abc123'");
  });

  it("keeps the production style policy nonce-only", () => {
    const prod = directives(
      buildContentSecurityPolicy({ nonce: "abc123", supabaseUrl: SUPABASE_URL, isDev: false }),
    );

    expect(prod.get("style-src")).toBe("'self' 'nonce-abc123'");
  });

  it("lets the browser reach only this app and the Supabase project", () => {
    const d = directives(
      buildContentSecurityPolicy({ nonce: "n", supabaseUrl: SUPABASE_URL, isDev: false }),
    );

    expect(d.get("connect-src")).toBe(`'self' ${SUPABASE_URL} wss://abcd1234.supabase.co`);
  });

  it("blocks framing, plugins and foreign form targets", () => {
    const d = directives(
      buildContentSecurityPolicy({ nonce: "n", supabaseUrl: SUPABASE_URL, isDev: false }),
    );

    expect(d.get("frame-ancestors")).toBe("'none'");
    expect(d.get("object-src")).toBe("'none'");
    expect(d.get("form-action")).toBe("'self'");
    expect(d.get("base-uri")).toBe("'self'");
  });
});

describe("generateNonce", () => {
  it("returns a fresh base64 value on every call", () => {
    const a = generateNonce();
    const b = generateNonce();

    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
});
