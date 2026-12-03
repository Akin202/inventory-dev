import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { buildSecretAad, encryptSecret, generateOrgDek } from "@/lib/crypto/secrets";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const CONN_ID = "33333333-3333-4333-8333-333333333333";
const SERVICE_ROLE = "eyJ-service-role-super-secret-value";
const VERCEL_SECRET = "sk_live_vercel_plaintext_value";

const dek = generateOrgDek();
const encToken = encryptSecret(
  "provider-token",
  dek,
  buildSecretAad(ORG_ID, "provider_connection", CONN_ID),
);

const tableData: Record<string, unknown> = {
  provider_connections: {
    id: CONN_ID,
    org_id: ORG_ID,
    provider: "supabase",
    label: "FlagIQ Supabase",
    team_id: null,
    encrypted_token: encToken.encryptedValue,
    iv: encToken.iv,
    auth_tag: encToken.authTag,
    key_version: encToken.keyVersion,
  },
  projects: [],
  project_accounts: [],
  env_vars: [],
  accounts: { id: "66666666-6666-4666-8666-666666666666" },
};

const applyCalls: Array<{ items: Array<Record<string, unknown>>; ctx: Record<string, unknown> }> = [];
let applyResult: Record<string, unknown> = { projectsLinked: 1, varsApplied: 1 };
vi.mock("@/lib/connectors/apply-sync", () => ({
  applySyncItems: async (items: Array<Record<string, unknown>>, ctx: Record<string, unknown>) => {
    applyCalls.push({ items, ctx });
    return applyResult;
  },
}));

// Chainable query builder: every filter returns itself; awaiting it or calling
// maybeSingle/single resolves with the table's canned data.
function queryFor(table: string) {
  const result = { data: tableData[table] ?? null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "limit", "update", "insert", "upsert"]) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = async () => result;
  builder.single = async () => result;
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return builder;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ from: (table: string) => queryFor(table) }),
}));

vi.mock("@/lib/auth/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/rbac")>();
  return {
    ...actual,
    requireOrgAdmin: async () => ({
      userId: "user-1",
      email: "admin@flagiq.org",
      orgId: ORG_ID,
      orgSlug: "flagiq",
      orgName: "FlagIQ",
      role: "admin" as const,
    }),
  };
});

vi.mock("@/lib/org-dek", () => ({ loadOrgDek: async () => dek }));

vi.mock("@/lib/audit", () => ({ recordAuditEvent: async () => undefined }));

vi.mock("@/lib/connectors/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/connectors/supabase")>();
  return {
    ...actual,
    fetchSupabaseProjects: async () => [
      {
        ref: "abcd1234",
        name: "Flag School",
        region: "eu-west-2",
        status: "ACTIVE_HEALTHY",
        organizationId: "org-x",
        apiUrl: "https://abcd1234.supabase.co",
        anonKey: "anon-public-key",
        serviceRoleKey: SERVICE_ROLE,
        dashboardUrl: "https://supabase.com/dashboard/project/abcd1234",
      },
    ],
  };
});

vi.mock("@/lib/connectors/vercel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/connectors/vercel")>();
  return {
    ...actual,
    fetchVercelProjects: async () => [
      {
        id: "prj_vercel_1234",
        name: "Flag School Web",
        framework: "nextjs",
        repoUrl: null,
        prodUrl: null,
        dashboardUrl: "https://vercel.com/flagiq/flag-school-web",
        envs: [
          { key: "PAYSTACK_SECRET_KEY", value: VERCEL_SECRET, targets: ["production"], isSecret: true },
        ],
      },
    ],
  };
});

async function callPreview(provider: "supabase" | "vercel") {
  const { POST } = await import("../route");
  const req = new NextRequest(`http://localhost/api/connectors/${provider}/sync`, {
    method: "POST",
    body: JSON.stringify({ connectionId: CONN_ID, mode: "preview" }),
  });
  return POST(req, { params: Promise.resolve({ provider }) });
}

describe("POST /api/connectors/[provider]/sync preview", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("never returns plaintext env values in a Supabase preview", async () => {
    const res = await callPreview("supabase");
    const raw = await res.text();

    expect(res.status).toBe(200);
    expect(raw).not.toContain(SERVICE_ROLE);
    const body = JSON.parse(raw) as { preview: Array<{ envDiffs: Array<Record<string, unknown>> }> };
    const diffs = body.preview.flatMap((item) => item.envDiffs);
    expect(diffs.length).toBeGreaterThan(0);
    for (const diff of diffs) {
      expect(diff).not.toHaveProperty("value");
      expect(diff).toHaveProperty("maskedHint");
    }
  });

  it("never returns plaintext env values in a Vercel preview", async () => {
    tableData.provider_connections = {
      ...(tableData.provider_connections as Record<string, unknown>),
      provider: "vercel",
    };
    const res = await callPreview("vercel");
    const raw = await res.text();

    expect(res.status).toBe(200);
    expect(raw).not.toContain(VERCEL_SECRET);
    const body = JSON.parse(raw) as { preview: Array<{ envDiffs: Array<Record<string, unknown>> }> };
    const diffs = body.preview.flatMap((item) => item.envDiffs);
    expect(diffs.length).toBeGreaterThan(0);
    for (const diff of diffs) {
      expect(diff).not.toHaveProperty("value");
    }
  });
});

async function callApply(provider: "supabase" | "vercel", extra: Record<string, unknown> = {}) {
  const { POST } = await import("../route");
  const req = new NextRequest(`http://localhost/api/connectors/${provider}/sync`, {
    method: "POST",
    body: JSON.stringify({ connectionId: CONN_ID, mode: "apply", ...extra }),
  });
  return POST(req, { params: Promise.resolve({ provider }) });
}

describe("POST /api/connectors/[provider]/sync apply", () => {
  beforeEach(() => {
    vi.resetModules();
    applyCalls.length = 0;
    applyResult = { projectsLinked: 1, varsApplied: 1 };
    tableData.provider_connections = {
      ...(tableData.provider_connections as Record<string, unknown>),
      provider: "vercel",
    };
  });

  it("hands the plan to the apply step server-side and returns only counts", async () => {
    const res = await callApply("vercel");
    const raw = await res.text();

    expect(res.status).toBe(200);
    expect(raw).not.toContain(VERCEL_SECRET);
    expect(JSON.parse(raw)).toEqual({ ok: true, provider: "vercel", projectsLinked: 1, varsApplied: 1 });
    const [call] = applyCalls;
    expect(call?.ctx).toMatchObject({ orgId: ORG_ID, connectionId: CONN_ID, provider: "vercel", source: "vercel_sync" });
    expect(call?.items[0]).toMatchObject({
      name: "Flag School Web",
      newProjectSlug: "flag-school-web-1234",
      link: { roleLabel: "hosting", externalResourceId: "prj_vercel_1234" },
    });
  });

  it("applies only the projects the admin ticked", async () => {
    await callApply("vercel", { selectedRefs: ["prj_somebody_else"] });

    expect(applyCalls[0]?.items).toEqual([]);
  });

  it("reports a part-way failure with what was saved", async () => {
    applyResult = { projectsLinked: 1, varsApplied: 3, error: "Failed to link X: boom" };

    const res = await callApply("vercel");

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ projectsLinked: 1, varsApplied: 3, error: expect.stringMatching(/part-way/) });
  });
});
