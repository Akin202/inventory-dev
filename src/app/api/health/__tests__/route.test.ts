import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { dbError: null as null | { message: string } };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: () => ({ select: async () => ({ error: state.dbError }) }),
  }),
}));

const { GET } = await import("../route");

beforeEach(() => {
  state.dbError = null;
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-123456");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-123456");
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
});

describe("GET /api/health", () => {
  it("reports ok when config and database are fine", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", crypto: "ready", db: "connected" });
  });

  it("reports a database outage as 503 without details", async () => {
    state.dbError = { message: "connection refused to 10.0.0.5" };
    const res = await GET();
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("10.0.0.5");
  });

  it("reports bad config as 503 without naming the variable values", async () => {
    vi.stubEnv("ENCRYPTION_MASTER_KEY", "too-short");
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "misconfigured" });
  });
});
