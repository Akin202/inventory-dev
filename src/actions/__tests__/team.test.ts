import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_MEMBER = "a0000000-0000-4000-8000-000000000001";
const OTHER_ADMIN_MEMBER = "a0000000-0000-4000-8000-000000000002";
const DEV_MEMBER = "d0000000-0000-4000-8000-000000000001";
const INVITE_ID = "10000000-0000-4000-8000-000000000001";
const CONNECTION_ID = "c0000000-0000-4000-8000-000000000001";
const MISSING_ID = "f0000000-0000-4000-8000-000000000000";

const state = {
  ops: [] as Op[],
  audit: [] as Array<Record<string, unknown>>,
  members: [] as Array<{ id: string; user_id: string; role: "admin" | "developer" }>,
};

const respond: Responder = (op) => {
  if (op.table === "org_memberships" && op.kind === "select") {
    const id = filterValue(op, "id");
    if (id) return ok(state.members.find((m) => m.id === id) ?? null);
    const role = filterValue(op, "role");
    return ok(state.members.filter((m) => !role || m.role === role).map((m) => ({ id: m.id })));
  }
  if (op.table === "org_invites" && op.kind === "delete") {
    return ok(filterValue(op, "id") === INVITE_ID ? { id: INVITE_ID, email: "new@flagiq.org" } : null);
  }
  if (op.table === "provider_connections" && op.kind === "delete") {
    return ok(filterValue(op, "id") === CONNECTION_ID ? { id: CONNECTION_ID, provider: "vercel", label: "FlagIQ Vercel" } : null);
  }
  if (op.table === "org_invites" && op.kind === "insert") return ok({ id: INVITE_ID });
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
      userId: "admin-user-1", email: "a@flagiq.org", orgId: ORG_ID, orgSlug: "flagiq", orgName: "FlagIQ", role: "admin",
    }),
  };
});
vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    state.audit.push(evt);
  },
}));

const { createInviteAction, updateMemberRoleAction, revokeInviteAction, deleteProviderConnectionAction } =
  await import("@/actions/team");

beforeEach(() => {
  state.ops = [];
  state.audit = [];
  state.members = [
    { id: ADMIN_MEMBER, user_id: "admin-user-1", role: "admin" },
    { id: DEV_MEMBER, user_id: "dev-user-1", role: "developer" },
  ];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-123456");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://inventory.flagiq.org/");
});

const writes = () => state.ops.filter((o) => o.kind !== "select");

describe("createInviteAction", () => {
  it("stores only a hash of the token and returns the raw token once in the link", async () => {
    const res = await createInviteAction({ email: "New@FlagIQ.org", role: "developer" });

    expect(res.ok).toBe(true);
    const url = res.ok ? res.data?.inviteUrl : "";
    expect(url).toMatch(/^https:\/\/inventory\.flagiq\.org\/invite\/[A-Za-z0-9_-]{20,}$/);
    const rawToken = url!.split("/invite/")[1]!;
    const insert = writes().find((o) => o.table === "org_invites");
    expect(insert?.payload).toMatchObject({ org_id: ORG_ID, email: "new@flagiq.org", role: "developer" });
    expect(JSON.stringify(insert?.payload)).not.toContain(rawToken);
    expect(JSON.stringify(state.audit)).not.toContain(rawToken);
    expect(state.audit[0]).toMatchObject({ action: "member.invite" });
  });
});

describe("updateMemberRoleAction", () => {
  it("promotes a developer and records from/to", async () => {
    const res = await updateMemberRoleAction(DEV_MEMBER, "admin");

    expect(res).toEqual({ ok: true });
    const update = writes()[0];
    expect(update).toMatchObject({ table: "org_memberships", kind: "update", payload: { role: "admin" } });
    expect(filterValue(update!, "org_id")).toBe(ORG_ID);
    expect(state.audit[0]).toMatchObject({ action: "member.role_change", metadata: { from: "developer", to: "admin" } });
  });

  it("refuses to demote the last admin, so the workspace can't be locked out", async () => {
    const res = await updateMemberRoleAction(ADMIN_MEMBER, "developer");

    expect(res.ok).toBe(false);
    expect(res.ok ? "" : res.error).toMatch(/last admin/i);
    expect(writes()).toEqual([]);
    expect(state.audit).toEqual([]);
  });

  it("allows demoting an admin when another admin remains", async () => {
    state.members.push({ id: OTHER_ADMIN_MEMBER, user_id: "admin-user-2", role: "admin" });

    expect(await updateMemberRoleAction(OTHER_ADMIN_MEMBER, "developer")).toEqual({ ok: true });
  });

  it("rejects a role that does not exist", async () => {
    const res = await updateMemberRoleAction(DEV_MEMBER, "owner" as never);

    expect(res.ok).toBe(false);
    expect(state.ops).toEqual([]);
  });

  it("does not claim a change for a member outside the workspace", async () => {
    const res = await updateMemberRoleAction(MISSING_ID, "admin");

    expect(res.ok).toBe(false);
    expect(writes()).toEqual([]);
    expect(state.audit).toEqual([]);
  });
});

describe("revokeInviteAction", () => {
  it("deletes within the org and audits", async () => {
    expect(await revokeInviteAction(INVITE_ID)).toEqual({ ok: true });
    const del = writes()[0];
    expect(filterValue(del!, "org_id")).toBe(ORG_ID);
    expect(state.audit[0]).toMatchObject({ action: "member.invite_revoke", targetId: INVITE_ID });
  });

  it("reports an unknown invite instead of pretending", async () => {
    expect((await revokeInviteAction(MISSING_ID)).ok).toBe(false);
    expect(state.audit).toEqual([]);
  });
});

describe("deleteProviderConnectionAction", () => {
  it("deletes the stored token within the org and audits", async () => {
    expect(await deleteProviderConnectionAction(CONNECTION_ID)).toEqual({ ok: true });
    expect(filterValue(writes()[0]!, "org_id")).toBe(ORG_ID);
    expect(state.audit[0]).toMatchObject({ action: "connector.delete", targetId: CONNECTION_ID });
  });

  it("reports an unknown connection", async () => {
    expect((await deleteProviderConnectionAction(MISSING_ID)).ok).toBe(false);
    expect(state.audit).toEqual([]);
  });
});
