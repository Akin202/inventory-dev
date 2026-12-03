import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = { exchangeError: null as null | { message: string }, codes: [] as string[] };

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: {
      exchangeCodeForSession: async (code: string) => {
        state.codes.push(code);
        return { error: state.exchangeError };
      },
    },
  }),
}));

const { GET } = await import("../route");
const call = (qs: string) => GET(new NextRequest(`https://inventory.flagiq.org/api/auth/callback${qs}`));

beforeEach(() => {
  state.exchangeError = null;
  state.codes = [];
});

describe("GET /api/auth/callback", () => {
  it("signs in and returns to the requested page on this site", async () => {
    const res = await call("?code=abc&next=/projects/flag-skool");
    expect(state.codes).toEqual(["abc"]);
    expect(res.headers.get("location")).toBe("https://inventory.flagiq.org/projects/flag-skool");
  });

  it("never redirects off-site", async () => {
    for (const next of ["//evil.com", "https://evil.com", "/\\evil.com"]) {
      const res = await call(`?code=abc&next=${encodeURIComponent(next)}`);
      expect(new URL(res.headers.get("location")!).host).toBe("inventory.flagiq.org");
    }
  });

  it("sends a missing or bad code back to login", async () => {
    expect((await call("")).headers.get("location")).toBe("https://inventory.flagiq.org/login?error=missing_code");
    state.exchangeError = { message: "expired" };
    expect((await call("?code=old")).headers.get("location")).toBe(
      "https://inventory.flagiq.org/login?error=auth_failed",
    );
  });
});
