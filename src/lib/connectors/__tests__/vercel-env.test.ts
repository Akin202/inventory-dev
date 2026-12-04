import { describe, expect, it, vi } from "vitest";
import { computeVercelSyncPlan, fetchVercelProjects } from "@/lib/connectors/vercel";

// Vercel's own encrypted envelope: base64 of {"v":...}. Must never be stored as a value.
const VERCEL_CIPHERTEXT = "eyJ2IjoidjIiLCJjIjoiYWJjIn0=";

type EnvRow = Record<string, unknown>;

function mockVercel(envs: EnvRow[], perVar: Record<string, EnvRow> = {}) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/v9/projects?")) {
      return new Response(JSON.stringify({ projects: [{ id: "prj_1", name: "webinar-tickets" }] }), { status: 200 });
    }
    const single = url.match(/\/v1\/projects\/prj_1\/env\/([^?]+)/);
    if (single) {
      const row = perVar[single[1]];
      return row ? new Response(JSON.stringify(row), { status: 200 }) : new Response("{}", { status: 404 });
    }
    if (url.includes("/v10/projects/prj_1/env")) {
      return new Response(JSON.stringify({ envs }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

async function envsOf(envs: EnvRow[], perVar?: Record<string, EnvRow>) {
  const { fetchImpl, calls } = mockVercel(envs, perVar);
  const [project] = await fetchVercelProjects("pat", "team_1", fetchImpl);
  return { envs: project!.envs, calls };
}

describe("fetchVercelProjects env values", () => {
  it("lists env vars from the current v10 endpoint with decrypt=true and the team", async () => {
    const { calls } = await envsOf([]);
    expect(calls.some((c) => c.includes("/v10/projects/prj_1/env?") && c.includes("decrypt=true") && c.includes("teamId=team_1"))).toBe(true);
  });

  it("keeps a plain value as-is", async () => {
    const { envs } = await envsOf([
      { id: "env_a", key: "NEXT_PUBLIC_APP_URL", type: "plain", value: "https://x.flagiq.org", target: ["production"] },
    ]);
    expect(envs[0]).toMatchObject({ value: "https://x.flagiq.org", unreadableReason: null });
  });

  it("keeps an encrypted value the list already decrypted", async () => {
    const { envs, calls } = await envsOf([
      { id: "env_b", key: "RESEND_API_KEY", type: "encrypted", decrypted: true, value: "re_live_123", target: ["production"] },
    ]);
    expect(envs[0]).toMatchObject({ value: "re_live_123", unreadableReason: null });
    expect(calls.some((c) => c.includes("/v1/projects/prj_1/env/env_b"))).toBe(false);
  });

  it("never stores Vercel ciphertext: fetches the variable on its own to get the real value", async () => {
    const { envs } = await envsOf(
      [{ id: "env_c", key: "NEXT_PUBLIC_SUPABASE_URL", type: "encrypted", decrypted: false, value: VERCEL_CIPHERTEXT, target: ["production"] }],
      { env_c: { id: "env_c", key: "NEXT_PUBLIC_SUPABASE_URL", type: "encrypted", decrypted: true, value: "https://abc.supabase.co" } },
    );
    expect(envs[0]).toMatchObject({ value: "https://abc.supabase.co", unreadableReason: null });
  });

  it("marks the value unreadable when it is still encrypted after the single-variable fetch", async () => {
    const { envs } = await envsOf(
      [{ id: "env_d", key: "PAYSTACK_SECRET_KEY", type: "encrypted", decrypted: false, value: VERCEL_CIPHERTEXT, target: ["production"] }],
      { env_d: { id: "env_d", key: "PAYSTACK_SECRET_KEY", type: "encrypted", decrypted: false, value: VERCEL_CIPHERTEXT } },
    );
    expect(envs[0]).toMatchObject({ value: null, unreadableReason: "encrypted" });
  });

  it("marks Sensitive variables unreadable without trying to fetch them (Vercel never reveals them)", async () => {
    const { envs, calls } = await envsOf([
      { id: "env_e", key: "SUPABASE_SERVICE_ROLE_KEY", type: "sensitive", value: "", target: ["production"] },
    ]);
    expect(envs[0]).toMatchObject({ value: null, unreadableReason: "sensitive" });
    expect(calls.some((c) => c.includes("/v1/projects/prj_1/env/env_e"))).toBe(false);
  });

  it("does not store empty values", async () => {
    const { envs } = await envsOf([{ id: "env_f", key: "EMPTY_ONE", type: "plain", value: "", target: ["production"] }]);
    expect(envs[0]).toMatchObject({ value: null, unreadableReason: "empty" });
  });

  it("drops Vercel system variables entirely", async () => {
    const { envs } = await envsOf([{ id: "env_g", key: "VERCEL_URL", type: "system", value: "x.vercel.app", target: ["production"] }]);
    expect(envs).toHaveLength(0);
  });
});

describe("computeVercelSyncPlan unreadable hints", () => {
  it("tells the admin why each key was skipped", async () => {
    const { fetchImpl } = mockVercel([
      { id: "env_e", key: "SUPABASE_SERVICE_ROLE_KEY", type: "sensitive", value: "", target: ["production"] },
      { id: "env_f", key: "EMPTY_ONE", type: "plain", value: "", target: ["production"] },
    ]);
    const discovered = await fetchVercelProjects("pat", "team_1", fetchImpl);
    const diffs = computeVercelSyncPlan(discovered, [], [], [])[0]!.envDiffs;

    const sensitive = diffs.find((d) => d.key === "SUPABASE_SERVICE_ROLE_KEY")!;
    expect(sensitive).toMatchObject({ action: "unreadable_remote", value: null });
    expect(sensitive.maskedHint).toMatch(/sensitive/i);
    expect(diffs.find((d) => d.key === "EMPTY_ONE")!.maskedHint).toMatch(/empty/i);
  });
});
