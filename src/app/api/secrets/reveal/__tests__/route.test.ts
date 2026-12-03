import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { buildSecretAad, encryptSecret, generateOrgDek } from "@/lib/crypto/secrets";

const mockState = {
  envVarRow: null as Record<string, unknown> | null,
  accountRow: null as Record<string, unknown> | null,
  auditEvents: [] as Array<Record<string, unknown>>,
  dek: generateOrgDek(),
  accessError: null as Error | null,
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === "env_vars") {
              return { data: mockState.envVarRow, error: null };
            }
            if (table === "accounts") {
              return { data: mockState.accountRow, error: null };
            }
            return { data: null, error: null };
          },
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/auth/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/rbac")>();
  return {
    ...actual,
    requireProjectAccess: async (projectId: string) => {
      if (mockState.accessError) throw mockState.accessError;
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
    requireOrgAdmin: async () => {
      throw new actual.AppHttpError(403, "Admin role is required");
    },
    requireAccountRevealAccess: async () => {
      if (mockState.accessError) throw mockState.accessError;
      return {
        userId: "user-1",
        email: "dev@flagiq.org",
        orgId: "11111111-1111-4111-8111-111111111111",
        orgSlug: "flagiq",
        orgName: "FlagIQ",
        role: "developer" as const,
      };
    },
  };
});

vi.mock("@/lib/org-dek", () => ({
  loadOrgDek: async () => mockState.dek,
}));

vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    mockState.auditEvents.push(evt);
  },
}));

describe("POST /api/secrets/reveal", () => {
  beforeEach(() => {
    mockState.auditEvents = [];
    mockState.accessError = null;
    const orgId = "11111111-1111-4111-8111-111111111111";
    const varId = "22222222-2222-4222-8222-222222222222";
    const enc = encryptSecret(
      "sk_live_flagiq_999",
      mockState.dek,
      buildSecretAad(orgId, "env_var", varId),
    );
    mockState.envVarRow = {
      id: varId,
      org_id: orgId,
      env_set_id: "33333333-3333-4333-8333-333333333333",
      key: "PAYSTACK_SECRET_KEY",
      encrypted_value: enc.encryptedValue,
      iv: enc.iv,
      auth_tag: enc.authTag,
      key_version: enc.keyVersion,
      env_sets: {
        project_id: "44444444-4444-4444-8444-444444444444",
        environment: "production",
      },
    };
  });

  it("logs audit event and returns decrypted secret with no-store header when authorized", async () => {
    const { POST } = await import("@/app/api/secrets/reveal/route");
    const req = new NextRequest("http://localhost:3004/api/secrets/reveal", {
      method: "POST",
      body: JSON.stringify({
        targetType: "env_var",
        id: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const json = await res.json();
    expect(json.value).toBe("sk_live_flagiq_999");
    expect(mockState.auditEvents).toHaveLength(1);
    expect(mockState.auditEvents[0]?.action).toBe("secret.reveal");
  });

  it("returns 403 and writes zero audit events when RBAC denies reveal", async () => {
    const { AppHttpError } = await import("@/lib/auth/rbac");
    mockState.accessError = new AppHttpError(403, "You are not assigned to this project");

    const { POST } = await import("@/app/api/secrets/reveal/route");
    const req = new NextRequest("http://localhost:3004/api/secrets/reveal", {
      method: "POST",
      body: JSON.stringify({
        targetType: "env_var",
        id: "22222222-2222-4222-8222-222222222222",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(mockState.auditEvents).toHaveLength(0);
  });

  describe("account logins", () => {
    const accountId = "66666666-6666-4666-8666-666666666666";

    beforeEach(() => {
      const enc = encryptSecret(
        "supabase-login: dev@flagiq.org / hunter2",
        mockState.dek,
        buildSecretAad("11111111-1111-4111-8111-111111111111", "account_credentials", accountId),
      );
      mockState.accountRow = {
        id: accountId,
        org_id: "11111111-1111-4111-8111-111111111111",
        label: "FlagIQ Supabase",
        encrypted_credentials: enc.encryptedValue,
        cred_iv: enc.iv,
        cred_tag: enc.authTag,
        key_version: enc.keyVersion,
      };
    });

    async function revealAccount() {
      const { POST } = await import("@/app/api/secrets/reveal/route");
      return POST(
        new NextRequest("http://localhost:3004/api/secrets/reveal", {
          method: "POST",
          body: JSON.stringify({ targetType: "account_credentials", id: accountId }),
        }),
      );
    }

    it("lets an assigned developer reveal a linked login and audits it first", async () => {
      const res = await revealAccount();

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.value).toBe("supabase-login: dev@flagiq.org / hunter2");
      expect(mockState.auditEvents).toHaveLength(1);
      expect(mockState.auditEvents[0]?.action).toBe("account.reveal_creds");
    });

    it("returns 403 with no audit row when the developer has no reveal assignment", async () => {
      const { AppHttpError } = await import("@/lib/auth/rbac");
      mockState.accessError = new AppHttpError(403, "No reveal assignment");

      const res = await revealAccount();

      expect(res.status).toBe(403);
      expect(mockState.auditEvents).toHaveLength(0);
    });
  });
});
