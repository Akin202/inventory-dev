import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = { refreshed: false };

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: { cookies: { setAll: (c: Array<{ name: string; value: string; options: object }>, h?: Record<string, string>) => void } },
  ) => ({
    auth: {
      getUser: async () => {
        if (state.refreshed) {
          opts.cookies.setAll([{ name: "sb-access-token", value: "rotated", options: { httpOnly: true, path: "/" } }], {
            "Cache-Control": "private, no-cache, no-store",
          });
        }
        return { data: { user: null }, error: null };
      },
    },
  }),
}));

const { proxy } = await import("@/proxy");

beforeEach(() => {
  state.refreshed = false;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-123456");
});

describe("proxy", () => {
  it("issues a fresh CSP nonce and passes the same nonce to the app", async () => {
    const a = await proxy(new NextRequest("https://inventory.flagiq.org/"));
    const b = await proxy(new NextRequest("https://inventory.flagiq.org/"));

    const nonce = a.headers.get("x-middleware-request-x-nonce");
    expect(nonce).toBeTruthy();
    expect(a.headers.get("content-security-policy")).toContain(`'nonce-${nonce}'`);
    expect(a.headers.get("content-security-policy")).toContain("https://abc.supabase.co");
    expect(b.headers.get("x-middleware-request-x-nonce")).not.toBe(nonce);
  });

  it("writes a refreshed session back to the browser with no-cache headers", async () => {
    state.refreshed = true;

    const res = await proxy(new NextRequest("https://inventory.flagiq.org/projects"));

    expect(res.cookies.get("sb-access-token")?.value).toBe("rotated");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
