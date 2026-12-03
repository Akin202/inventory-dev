import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCOUNT_ID = "66666666-6666-4666-8666-666666666666";
const FOREIGN_ACCOUNT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const VAR_ID = "77777777-7777-4777-8777-777777777777";

const state = {
  ops: [] as Op[],
  audit: [] as Array<Record<string, unknown>>,
  writes: [] as Array<Record<string, unknown>>,
  failKey: null as string | null,
  denyAccess: false,
};

const respond: Responder = (op) => {
  if (op.kind !== "select") return ok();
  if (op.table === "accounts") {
    return ok(filterValue(op, "id") === ACCOUNT_ID ? { id: ACCOUNT_ID, label: "FlagIQ Supabase" } : null);
  }
  if (op.table === "env_vars") {
    return ok(
      filterValue(op, "id") === VAR_ID
        ? { id: VAR_ID, key: "STRIPE_KEY", env_sets: { project_id: PROJECT_ID, environment: "production" } }
        : null,
    );
  }
  return ok([]);
};

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => {
    const { client, ops } = createRecordingClient(respond);
    return {
      from: (table: string) => {
        const b = client.from(table);
        state.ops.push(ops[ops.length - 1]);
        return b;
      },
    };
  },
}));
vi.mock("@/lib/auth/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/rbac")>();
  return {
    ...actual,
    requireProjectAccess: async (projectId: string) => {
      if (state.denyAccess) throw new actual.AppHttpError(403, "You cannot reveal secrets for this project");
      return {
        userId: "dev-1", email: "d@flagiq.org", orgId: ORG_ID, orgSlug: "flagiq", orgName: "FlagIQ",
        role: "developer", projectId,
      };
    },
  };
});
vi.mock("@/lib/org-dek", () => ({ loadOrgDek: async () => Buffer.alloc(32, 7) }));
vi.mock("@/lib/env-store", () => ({
  upsertEncryptedEnvVar: async (input: Record<string, unknown>) => {
    if (input.key === state.failKey) throw new Error(`Failed to insert ${input.key}: boom`);
    state.writes.push(input);
    return "created";
  },
}));
vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    state.audit.push(evt);
  },
}));

const { upsertEnvVarAction, bulkImportEnvAction, deleteEnvVarAction } = await import("@/actions/env-vars");

beforeEach(() => {
  state.ops = [];
  state.audit = [];
  state.writes = [];
  state.failKey = null;
  state.denyAccess = false;
});

describe("upsertEnvVarAction", () => {
  const base = { projectId: PROJECT_ID, environment: "production", key: "STRIPE_KEY", value: "sk_live_secret_123" };

  it("encrypts via the store and audits without the value", async () => {
    const res = await upsertEnvVarAction({ ...base, linkedAccountId: ACCOUNT_ID });

    expect(res).toEqual({ ok: true });
    expect(state.writes).toHaveLength(1);
    expect(state.audit.map((a) => a.action)).toEqual(["secret.update"]);
    expect(JSON.stringify(state.audit)).not.toContain("sk_live_secret_123");
  });

  it("refuses to link an account from another workspace", async () => {
    const res = await upsertEnvVarAction({ ...base, linkedAccountId: FOREIGN_ACCOUNT_ID });

    expect(res.ok).toBe(false);
    expect(state.writes).toEqual([]);
    expect(state.audit).toEqual([]);
  });

  it("writes nothing for a developer without reveal rights", async () => {
    state.denyAccess = true;

    const res = await upsertEnvVarAction(base);

    expect(res).toEqual({ ok: false, error: "You cannot reveal secrets for this project" });
    expect(state.writes).toEqual([]);
  });
});

describe("bulkImportEnvAction", () => {
  it("imports every key and audits the counts", async () => {
    const res = await bulkImportEnvAction({
      projectId: PROJECT_ID, environment: "local", rawEnvText: "A=1\nB=2\nC=3",
    });

    expect(res).toMatchObject({ ok: true, data: { created: 3, updated: 0, skipped: 0 } });
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({ action: "env.import", metadata: { created: 3 } });
  });

  it("still audits the keys it wrote when a later key fails", async () => {
    state.failKey = "B";

    const res = await bulkImportEnvAction({
      projectId: PROJECT_ID, environment: "local", rawEnvText: "A=1\nB=2\nC=3",
    });

    expect(res.ok).toBe(false);
    expect(state.writes.map((w) => w.key)).toEqual(["A"]);
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({
      action: "env.import",
      metadata: { created: 1, updated: 0, skipped: 0, failedKey: "B" },
    });
  });
});

describe("deleteEnvVarAction", () => {
  it("deletes within the org only and audits", async () => {
    const res = await deleteEnvVarAction(PROJECT_ID, VAR_ID);

    expect(res).toEqual({ ok: true });
    const del = state.ops.find((o) => o.kind === "delete");
    expect(filterValue(del!, "id")).toBe(VAR_ID);
    expect(filterValue(del!, "org_id")).toBe(ORG_ID);
    expect(state.audit[0]).toMatchObject({ action: "secret.delete", targetId: VAR_ID });
  });

  it("reports a variable from another project as not found", async () => {
    const res = await deleteEnvVarAction("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", VAR_ID);

    expect(res.ok).toBe(false);
    expect(state.ops.some((o) => o.kind === "delete")).toBe(false);
  });

  it("rejects ids that are not UUIDs before touching the database", async () => {
    const res = await deleteEnvVarAction(PROJECT_ID, "not-a-uuid");

    expect(res.ok).toBe(false);
    expect(state.ops).toEqual([]);
  });
});

