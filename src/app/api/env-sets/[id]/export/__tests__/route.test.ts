import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { buildSecretAad, encryptSecret, generateOrgDek } from "@/lib/crypto/secrets";

const state = {
  dek: generateOrgDek(),
  auditEvents: [] as Array<Record<string, unknown>>,
  denyAccess: false,
  envVars: [] as Array<Record<string, unknown>>,
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => {
      if (table === "env_sets") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "33333333-3333-4333-8333-333333333333",
                  org_id: "11111111-1111-4111-8111-111111111111",
                  project_id: "44444444-4444-4444-8444-444444444444",
                  environment: "local",
                  projects: { slug: "flag-skool" },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            order: async () => ({ data: state.envVars, error: null }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("@/lib/auth/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/rbac")>();
  return {
    ...actual,
    requireProjectAccess: async (projectId: string) => {
      if (state.denyAccess) {
        throw new actual.AppHttpError(403, "Secret reveal permission is disabled");
      }
      return {
        userId: "user-1",
        email: "dev@flagiq.org",
        orgId: "11111111-1111-4111-8111-111111111111",
        orgSlug: "flagiq",
        orgName: "FlagIQ",
        role: "developer" as const,
        projectId,
      };
    },
  };
});

vi.mock("@/lib/org-dek", () => ({
  loadOrgDek: async () => state.dek,
}));

vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    state.auditEvents.push(evt);
  },
}));

describe("POST /api/env-sets/[id]/export", () => {
  beforeEach(() => {
    state.auditEvents = [];
    state.denyAccess = false;
    const orgId = "11111111-1111-4111-8111-111111111111";
    const id1 = "aaaa1111-1111-4111-8111-111111111111";
    const id2 = "bbbb2222-2222-4222-8222-222222222222";
    const e1 = encryptSecret("https://abc.supabase.co", state.dek, buildSecretAad(orgId, "env_var", id1));
    const e2 = encryptSecret("hello world", state.dek, buildSecretAad(orgId, "env_var", id2));
    state.envVars = [
      {
        id: id1,
        key: "NEXT_PUBLIC_SUPABASE_URL",
        encrypted_value: e1.encryptedValue,
        iv: e1.iv,
        auth_tag: e1.authTag,
        key_version: e1.keyVersion,
      },
      {
        id: id2,
        key: "APP_TITLE",
        encrypted_value: e2.encryptedValue,
        iv: e2.iv,
        auth_tag: e2.authTag,
        key_version: e2.keyVersion,
      },
    ];
  });

  it("exports formatted .env content with no-store header and logs env.export", async () => {
    const { POST } = await import("@/app/api/env-sets/[id]/export/route");
    const req = new NextRequest("http://localhost:3004/api/env-sets/33333333-3333-4333-8333-333333333333/export", {
      method: "POST",
    });

    const res = await POST(req, {
      params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const json = await res.json();
    expect(json.filename).toBe("flag-skool.env.local");
    expect(json.count).toBe(2);
    const lines = (json.content as string).split("\n");
    expect(lines[0]).toBe("# flag-skool · local environment");
    expect(lines.some((l) => l.startsWith("# Save as .env.local in the project root"))).toBe(true);
    expect(json.content).toContain("NEXT_PUBLIC_SUPABASE_URL=https://abc.supabase.co\nAPP_TITLE='hello world'\n");
    expect(json.saveAs).toBe(".env.local");
    expect(state.auditEvents).toHaveLength(1);
    expect(state.auditEvents[0]?.action).toBe("env.export");
  });

  it("denies export with 403 and writes no audit log when RBAC denies", async () => {
    state.denyAccess = true;
    const { POST } = await import("@/app/api/env-sets/[id]/export/route");
    const req = new NextRequest("http://localhost:3004/api/env-sets/33333333-3333-4333-8333-333333333333/export", {
      method: "POST",
    });

    const res = await POST(req, {
      params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }),
    });
    expect(res.status).toBe(403);
    expect(state.auditEvents).toHaveLength(0);
  });
});
