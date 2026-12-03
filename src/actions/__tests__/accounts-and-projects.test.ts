import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSecretAad, decryptSecret, generateOrgDek } from "@/lib/crypto/secrets";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_ID = "66666666-6666-4666-8666-666666666666";
const PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MEMBER_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const OUTSIDER_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const FOREIGN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const dek = generateOrgDek();
const state = { ops: [] as Op[], audit: [] as Array<Record<string, unknown>> };

const inOrg = (op: Op, known: string[]) => {
  const asked = filterValue(op, "id");
  const ids = Array.isArray(asked) ? asked : [asked];
  return ok(ids.filter((id) => known.includes(id as string)).map((id) => ({ id })));
};

const respond: Responder = (op) => {
  if (op.kind === "delete" && op.table === "project_accounts") return ok({ id: filterValue(op, "id") });
  if (op.kind === "delete" && op.table === "project_memberships") return ok([{ id: "pm-1" }]);
  if (op.kind !== "select") return ok();
  if (op.table === "projects") return inOrg(op, [PROJECT_ID]);
  if (op.table === "accounts") {
    return ok(filterValue(op, "id") === ACCOUNT_ID ? { id: ACCOUNT_ID, label: "FlagIQ Supabase" } : null);
  }
  if (op.table === "org_memberships") {
    return ok(filterValue(op, "user_id") === MEMBER_ID ? { user_id: MEMBER_ID } : null);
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

const accountInput = {
  provider: "supabase",
  label: "FlagIQ Supabase",
  accountIdentifier: "ops@flagiq.org",
  dashboardUrl: "https://supabase.com/dashboard",
};

const updates = (table: string) => state.ops.filter((op) => op.table === table && op.kind === "update");

describe("updateAccountAction", () => {
  beforeEach(() => {
    state.ops = [];
    state.audit = [];
  });

  it("keeps the stored login untouched when credentials mode is keep", async () => {
    const { updateAccountAction } = await import("@/actions/accounts");

    const res = await updateAccountAction(ACCOUNT_ID, { ...accountInput, credentialsMode: "keep" });

    expect(res.ok).toBe(true);
    const payload = updates("accounts")[0]?.payload as Record<string, unknown>;
    expect(payload).toMatchObject({ label: "FlagIQ Supabase", account_identifier: "ops@flagiq.org" });
    expect(payload).not.toHaveProperty("encrypted_credentials");
    expect(filterValue(updates("accounts")[0] as Op, "org_id")).toBe(ORG_ID);
  });

  it("re-encrypts a rotated login bound to this account and audits the rotation", async () => {
    const { updateAccountAction } = await import("@/actions/accounts");

    const res = await updateAccountAction(ACCOUNT_ID, {
      ...accountInput,
      credentialsMode: "replace",
      credentialsSecret: "new-password-2027",
    });

    expect(res.ok).toBe(true);
    const payload = updates("accounts")[0]?.payload as Record<string, string | number>;
    expect(payload.encrypted_credentials).not.toContain("new-password-2027");
    const roundTrip = decryptSecret(
      {
        encryptedValue: payload.encrypted_credentials as string,
        iv: payload.cred_iv as string,
        authTag: payload.cred_tag as string,
        keyVersion: payload.key_version as number,
      },
      dek,
      buildSecretAad(ORG_ID, "account_credentials", ACCOUNT_ID),
    );
    expect(roundTrip).toBe("new-password-2027");
    expect(state.audit[0]).toMatchObject({ action: "account.update", metadata: { credentials: "replaced" } });
  });

  it("rejects replace mode without a new login", async () => {
    const { updateAccountAction } = await import("@/actions/accounts");

    const res = await updateAccountAction(ACCOUNT_ID, { ...accountInput, credentialsMode: "replace", credentialsSecret: "  " });

    expect(res.ok).toBe(false);
    expect(updates("accounts")).toHaveLength(0);
  });

  it("clears the stored login when asked", async () => {
    const { updateAccountAction } = await import("@/actions/accounts");

    await updateAccountAction(ACCOUNT_ID, { ...accountInput, credentialsMode: "clear" });

    expect(updates("accounts")[0]?.payload).toMatchObject({
      encrypted_credentials: null,
      cred_iv: null,
      cred_tag: null,
    });
  });

  it("returns not found for an account outside the org", async () => {
    const { updateAccountAction } = await import("@/actions/accounts");

    const res = await updateAccountAction(FOREIGN_ID, { ...accountInput, credentialsMode: "keep" });

    expect(res.ok).toBe(false);
    expect(updates("accounts")).toHaveLength(0);
  });
});

describe("project link and membership scoping", () => {
  beforeEach(() => {
    state.ops = [];
    state.audit = [];
  });

  it("refuses to link an account from another org", async () => {
    const { linkAccountToProjectAction } = await import("@/actions/projects");

    const res = await linkAccountToProjectAction({ projectId: PROJECT_ID, accountId: FOREIGN_ID, roleLabel: "primary_db" });

    expect(res.ok).toBe(false);
    expect(state.ops.filter((op) => op.table === "project_accounts" && op.kind !== "select")).toHaveLength(0);
  });

  it("refuses to give project access to someone outside the org", async () => {
    const { upsertProjectMemberAction } = await import("@/actions/projects");

    const res = await upsertProjectMemberAction({ projectId: PROJECT_ID, userId: OUTSIDER_ID, canRevealSecrets: true });

    expect(res.ok).toBe(false);
    expect(state.ops.filter((op) => op.table === "project_memberships" && op.kind !== "select")).toHaveLength(0);
  });

  it("assigns an org member to an in-org project", async () => {
    const { upsertProjectMemberAction } = await import("@/actions/projects");

    const res = await upsertProjectMemberAction({ projectId: PROJECT_ID, userId: MEMBER_ID, canRevealSecrets: false });

    expect(res.ok).toBe(true);
  });

  it("audits unlinking an account and removing a member", async () => {
    const { removeProjectMemberAction, unlinkProjectAccountAction } = await import("@/actions/projects");

    await unlinkProjectAccountAction("ffffffff-ffff-4fff-8fff-ffffffffffff");
    await removeProjectMemberAction(PROJECT_ID, MEMBER_ID);

    expect(state.audit.map((e) => e.action)).toEqual(["project.unlink_account", "project.remove_member"]);
  });
});
