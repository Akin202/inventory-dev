import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { createRecordingClient, filterValue, ok, type Op, type QueryResult } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ID = "99999999-9999-4999-8999-999999999999";
const SET_ID = "55555555-5555-4555-8555-555555555555";
const EXISTING_VAR_ID = "77777777-7777-4777-8777-777777777777";
const MASTER = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const state = {
  ops: [] as Op[],
  respond: ((): QueryResult => ok()) as (op: Op) => QueryResult,
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => {
    const { client, ops } = createRecordingClient((op) => state.respond(op));
    return {
      from: (table: string) => {
        const b = client.from(table);
        state.ops.push(ops[ops.length - 1]);
        return b;
      },
    };
  },
}));

const { recordAuditEvent } = await import("@/lib/audit");
const { upsertEncryptedEnvVar } = await import("@/lib/env-store");
const { bootstrapFlagIqOrg } = await import("@/lib/bootstrap");
const { handleRouteError, safeRedirectPath } = await import("@/lib/http");
const { AppHttpError } = await import("@/lib/auth/rbac");
const { buildSecretAad, decryptSecret, generateOrgDek, unwrapOrgDek } = await import("@/lib/crypto/secrets");

const writes = () => state.ops.filter((o) => o.kind !== "select");

beforeEach(() => {
  state.ops = [];
  state.respond = () => ok();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-123456");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-123456");
  vi.stubEnv("ENCRYPTION_MASTER_KEY", MASTER);
  vi.stubEnv("BOOTSTRAP_ADMIN_EMAIL", "Owner@FlagIQ.org");
});

describe("recordAuditEvent", () => {
  const evt = {
    orgId: ORG_ID, actorUserId: USER_ID, action: "secret.reveal", targetType: "env_var", targetId: "x",
  };

  it("writes one audit row", async () => {
    await recordAuditEvent(evt);
    expect(writes()).toEqual([
      expect.objectContaining({
        table: "audit_logs",
        kind: "insert",
        payload: expect.objectContaining({ org_id: ORG_ID, action: "secret.reveal", project_id: null, metadata: {} }),
      }),
    ]);
  });

  it("throws when the row can't be written, so callers never reveal unaudited", async () => {
    state.respond = () => ({ data: null, error: { message: "db down" } });
    await expect(recordAuditEvent(evt)).rejects.toThrow(/audit/);
  });

  it("rejects a malformed event before touching the database", async () => {
    await expect(recordAuditEvent({ ...evt, orgId: "nope" })).rejects.toBeInstanceOf(ZodError);
    expect(state.ops).toEqual([]);
  });
});

describe("upsertEncryptedEnvVar", () => {
  const dek = generateOrgDek();
  const input = {
    orgId: ORG_ID, projectId: PROJECT_ID, environment: "local" as const, key: "STRIPE_KEY",
    value: "sk_live_very_secret_42", isSecret: true, source: "manual" as const, actorUserId: USER_ID,
  };

  it("creates the env set if needed and stores only ciphertext bound to the new row id", async () => {
    state.respond = (op) => {
      if (op.table === "env_sets" && op.kind === "insert") return ok({ id: SET_ID });
      return ok(null);
    };

    expect(await upsertEncryptedEnvVar(input, dek)).toBe("created");

    const insert = writes().find((o) => o.table === "env_vars")!;
    const row = insert.payload as Record<string, string>;
    expect(JSON.stringify(row)).not.toContain("sk_live_very_secret_42");
    expect(row).toMatchObject({ org_id: ORG_ID, env_set_id: SET_ID, key: "STRIPE_KEY", masked_hint: "sk_l••••t_42" });
    const plain = decryptSecret(
      { encryptedValue: row.encrypted_value, iv: row.iv, authTag: row.auth_tag, keyVersion: 1 },
      dek,
      buildSecretAad(ORG_ID, "env_var", row.id),
    );
    expect(plain).toBe("sk_live_very_secret_42");
  });

  it("re-encrypts in place for an existing key", async () => {
    state.respond = (op) => {
      if (op.table === "env_sets") return ok({ id: SET_ID });
      if (op.table === "env_vars" && op.kind === "select") return ok({ id: EXISTING_VAR_ID });
      return ok();
    };

    expect(await upsertEncryptedEnvVar(input, dek)).toBe("updated");

    const update = writes().find((o) => o.table === "env_vars")!;
    expect(update.kind).toBe("update");
    expect(filterValue(update, "id")).toBe(EXISTING_VAR_ID);
    const row = update.payload as Record<string, string>;
    expect(
      decryptSecret(
        { encryptedValue: row.encrypted_value, iv: row.iv, authTag: row.auth_tag, keyVersion: 1 },
        dek,
        buildSecretAad(ORG_ID, "env_var", EXISTING_VAR_ID),
      ),
    ).toBe("sk_live_very_secret_42");
  });

  it("leaves an existing key alone when overwrite is off", async () => {
    state.respond = (op) => (op.table === "env_sets" ? ok({ id: SET_ID }) : ok({ id: EXISTING_VAR_ID }));

    expect(await upsertEncryptedEnvVar({ ...input, overwriteExisting: false }, dek)).toBe("skipped");
    expect(writes()).toEqual([]);
  });
});

describe("bootstrapFlagIqOrg", () => {
  const emptyDb = (op: Op): QueryResult =>
    op.table === "organizations" && op.kind === "select" ? ({ data: null, error: null, count: 0 } as QueryResult) : ok();

  it("refuses anyone but the configured bootstrap email, before any write", async () => {
    state.respond = emptyDb;
    await expect(bootstrapFlagIqOrg(USER_ID, "someone@else.com")).rejects.toMatchObject({ status: 403 });
    expect(writes()).toEqual([]);
  });

  it("creates the org with a DEK only the master key opens, an admin seat, and an audit row", async () => {
    state.respond = emptyDb;

    const { orgId } = await bootstrapFlagIqOrg(USER_ID, " owner@flagiq.org ");

    const [org, membership, audit] = writes();
    const o = org!.payload as Record<string, string | number>;
    const dek = unwrapOrgDek(
      { encryptedDek: o.encrypted_dek as string, iv: o.dek_iv as string, authTag: o.dek_tag as string, keyVersion: 1 },
      orgId,
      MASTER,
    );
    expect(dek).toHaveLength(32);
    expect(membership).toMatchObject({ table: "org_memberships", payload: { org_id: orgId, user_id: USER_ID, role: "admin" } });
    expect(audit).toMatchObject({ table: "audit_logs", payload: expect.objectContaining({ action: "org.bootstrap" }) });
  });

  it("removes the half-made org if the admin seat can't be created, so bootstrap can be retried", async () => {
    state.respond = (op) =>
      op.table === "org_memberships" ? { data: null, error: { message: "fk violation" } } : emptyDb(op);

    await expect(bootstrapFlagIqOrg(USER_ID, "owner@flagiq.org")).rejects.toThrow(/membership/);

    const orgInsert = writes().find((o) => o.table === "organizations" && o.kind === "insert")!;
    const rollback = writes().find((o) => o.table === "organizations" && o.kind === "delete");
    expect(rollback).toBeDefined();
    expect(filterValue(rollback!, "id")).toBe((orgInsert.payload as { id: string }).id);
  });
});

describe("http helpers", () => {
  it("maps errors to status codes without leaking internals", async () => {
    const forbidden = handleRouteError(new AppHttpError(403, "No"));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("Cache-Control")).toContain("no-store");

    const crash = handleRouteError(new Error("relation secret_table does not exist"));
    expect(crash.status).toBe(500);
    expect(await crash.json()).toEqual({ error: "Internal server error" });
  });

  it("only follows same-site relative redirects", () => {
    expect(safeRedirectPath("/projects/x")).toBe("/projects/x");
    expect(safeRedirectPath("//evil.com")).toBe("/");
    expect(safeRedirectPath("https://evil.com")).toBe("/");
    expect(safeRedirectPath(null, "/login")).toBe("/login");
    expect(safeRedirectPath("/\\evil.com")).toBe("/");
    expect(safeRedirectPath("/ok\nSet-Cookie: x")).toBe("/");
  });
});
