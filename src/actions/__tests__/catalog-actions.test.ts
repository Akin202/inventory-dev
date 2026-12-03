import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSecretAad, decryptSecret, generateOrgDek } from "@/lib/crypto/secrets";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const KNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MISSING = "f0000000-0000-4000-8000-000000000000";
const USER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const dek = generateOrgDek();
const state = { ops: [] as Op[], audit: [] as Array<Record<string, unknown>> };
const known = (op: Op) => filterValue(op, "id") === KNOWN;

const respond: Responder = (op) => {
  if (op.table === "projects" && op.kind === "insert") return ok({ id: KNOWN, slug: "flag-skool" });
  if (op.table === "projects" && op.kind === "update") return ok(known(op) ? { id: KNOWN } : null);
  if (op.table === "accounts" && op.kind === "delete") return ok(known(op) ? { id: KNOWN, label: "Old Vercel" } : null);
  if (op.table === "project_accounts" && op.kind === "delete") return ok(known(op) ? { id: KNOWN } : null);
  if (op.table === "project_memberships" && op.kind === "delete") {
    return ok(filterValue(op, "user_id") === USER ? [{ id: "pm-1" }] : []);
  }
  return ok();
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
    requireOrgAdmin: async () => ({
      userId: "admin-1", email: "a@flagiq.org", orgId: ORG_ID, orgSlug: "flagiq", orgName: "FlagIQ", role: "admin",
    }),
  };
});
vi.mock("@/lib/org-dek", () => ({ loadOrgDek: async () => dek }));
vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    state.audit.push(evt);
  },
}));

const { createAccountAction, deleteAccountAction } = await import("@/actions/accounts");
const { createProjectAction, updateProjectAction, unlinkProjectAccountAction, removeProjectMemberAction } =
  await import("@/actions/projects");

const writes = () => state.ops.filter((o) => o.kind !== "select");

beforeEach(() => {
  state.ops = [];
  state.audit = [];
});

describe("createAccountAction", () => {
  const base = { provider: "vercel", label: "FlagIQ Vercel", accountIdentifier: "ops@flagiq.org" };

  it("stores the login only as ciphertext bound to the new account", async () => {
    const res = await createAccountAction({ ...base, credentialsSecret: "hunter2-password" });

    expect(res.ok).toBe(true);
    const row = writes()[0]!.payload as Record<string, string>;
    expect(JSON.stringify([row, state.audit])).not.toContain("hunter2-password");
    expect(
      decryptSecret(
        { encryptedValue: row.encrypted_credentials, iv: row.cred_iv, authTag: row.cred_tag, keyVersion: 1 },
        dek,
        buildSecretAad(ORG_ID, "account_credentials", row.id),
      ),
    ).toBe("hunter2-password");
    expect(state.audit[0]).toMatchObject({ action: "account.create", targetId: row.id });
  });

  it("stores no credential columns when no login is given", async () => {
    await createAccountAction(base);
    expect(writes()[0]!.payload).toMatchObject({ encrypted_credentials: null, cred_iv: null, cred_tag: null });
  });
});

describe("deleteAccountAction", () => {
  it("deletes within the org and audits the label", async () => {
    expect(await deleteAccountAction(KNOWN)).toEqual({ ok: true });
    expect(filterValue(writes()[0]!, "org_id")).toBe(ORG_ID);
    expect(state.audit[0]).toMatchObject({ action: "account.delete", metadata: { label: "Old Vercel" } });
  });

  it("does not audit a delete that matched nothing", async () => {
    expect((await deleteAccountAction(MISSING)).ok).toBe(false);
    expect(state.audit).toEqual([]);
  });
});

describe("projects", () => {
  const project = { name: "Flag Skool", slug: "flag-skool", status: "active" };

  it("creates a project with its three env sets and audits it", async () => {
    const res = await createProjectAction(project);

    expect(res).toEqual({ ok: true, data: { id: KNOWN, slug: "flag-skool" } });
    const sets = writes().find((o) => o.table === "env_sets")!.payload as Array<{ environment: string }>;
    expect(sets.map((s) => s.environment)).toEqual(["local", "preview", "production"]);
    expect(state.audit[0]).toMatchObject({ action: "project.create" });
  });

  it("does not audit an update to a project outside the org", async () => {
    expect((await updateProjectAction(MISSING, project)).ok).toBe(false);
    expect(state.audit).toEqual([]);
    expect(await updateProjectAction(KNOWN, project)).toEqual({ ok: true });
    expect(state.audit[0]).toMatchObject({ action: "project.update", targetId: KNOWN });
  });

  it("does not audit unlinking a link that isn't there", async () => {
    expect((await unlinkProjectAccountAction(MISSING)).ok).toBe(false);
    expect(state.audit).toEqual([]);
  });

  it("does not audit removing someone who wasn't assigned", async () => {
    expect((await removeProjectMemberAction(KNOWN, MISSING)).ok).toBe(false);
    expect(state.audit).toEqual([]);
    expect(await removeProjectMemberAction(KNOWN, USER)).toEqual({ ok: true });
    expect(state.audit).toHaveLength(1);
  });

  it("rejects malformed ids before touching the database", async () => {
    expect((await unlinkProjectAccountAction("x")).ok).toBe(false);
    expect((await removeProjectMemberAction("x", USER)).ok).toBe(false);
    expect((await deleteAccountAction("x")).ok).toBe(false);
    expect(state.ops).toEqual([]);
  });
});
