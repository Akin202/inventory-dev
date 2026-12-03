import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const INVITE_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";

interface Op {
  table: string;
  kind: "select" | "insert" | "update" | "upsert";
  payload?: Record<string, unknown>;
  filters: Array<[string, string, unknown]>;
}

const state = {
  invite: null as Record<string, unknown> | null,
  existingRole: null as string | null,
  inviteAlreadyClaimed: false,
  ops: [] as Op[],
};

function builder(table: string) {
  const op: Op = { table, kind: "select", filters: [] };
  state.ops.push(op);

  const resolve = () => {
    if (table === "org_invites" && op.kind === "select") {
      return { data: state.invite, error: null };
    }
    if (table === "org_invites" && op.kind === "update") {
      // A conditional claim only succeeds while accepted_at is still null.
      const conditional = op.filters.some(([kind, col]) => kind === "is" && col === "accepted_at");
      if (conditional && state.inviteAlreadyClaimed) return { data: null, error: null };
      return { data: { id: INVITE_ID }, error: null };
    }
    if (table === "org_memberships" && op.kind === "select") {
      return { data: state.existingRole ? { role: state.existingRole } : null, error: null };
    }
    return { data: null, error: null };
  };

  const b: Record<string, unknown> = {
    select: () => b,
    insert: (payload: Record<string, unknown>) => ((op.kind = "insert"), (op.payload = payload), b),
    update: (payload: Record<string, unknown>) => ((op.kind = "update"), (op.payload = payload), b),
    upsert: (payload: Record<string, unknown>) => ((op.kind = "upsert"), (op.payload = payload), b),
    eq: (col: string, val: unknown) => (op.filters.push(["eq", col, val]), b),
    is: (col: string, val: unknown) => (op.filters.push(["is", col, val]), b),
    maybeSingle: async () => resolve(),
    single: async () => resolve(),
    then: (onFulfilled: (value: unknown) => unknown) => onFulfilled(resolve()),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ from: (table: string) => builder(table) }),
}));

vi.mock("@/lib/auth/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/rbac")>();
  return {
    ...actual,
    requireSessionUser: async () => ({ userId: USER_ID, email: "dev@flagiq.org" }),
  };
});

vi.mock("@/lib/audit", () => ({ recordAuditEvent: async () => undefined }));

async function accept() {
  const { POST } = await import("../route");
  return POST(
    new NextRequest("http://localhost/api/invites/accept", {
      method: "POST",
      body: JSON.stringify({ token: "raw-invite-token-value" }),
    }),
  );
}

function membershipWrites(): Op[] {
  return state.ops.filter(
    (op) => op.table === "org_memberships" && op.kind !== "select",
  );
}

describe("POST /api/invites/accept", () => {
  beforeEach(() => {
    state.ops = [];
    state.existingRole = null;
    state.inviteAlreadyClaimed = false;
    state.invite = {
      id: INVITE_ID,
      org_id: ORG_ID,
      email: "dev@flagiq.org",
      role: "developer",
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      accepted_at: null,
    };
  });

  it("creates a membership with the invited role for a new member", async () => {
    const res = await accept();

    expect(res.status).toBe(200);
    const writes = membershipWrites();
    expect(writes).toHaveLength(1);
    expect(writes[0].payload).toMatchObject({ org_id: ORG_ID, user_id: USER_ID, role: "developer" });
  });

  it("claims the invite conditionally so it can only be used once", async () => {
    state.inviteAlreadyClaimed = true;

    const res = await accept();

    expect(res.status).toBe(409);
    expect(membershipWrites()).toHaveLength(0);
  });

  it("never demotes an existing admin who accepts a developer invite", async () => {
    state.existingRole = "admin";

    const res = await accept();

    expect(res.status).toBe(200);
    const demotions = membershipWrites().filter((op) => op.payload?.role === "developer");
    expect(demotions).toHaveLength(0);
  });

  it("upgrades an existing developer who accepts an admin invite", async () => {
    state.existingRole = "developer";
    state.invite = { ...state.invite, role: "admin" };

    const res = await accept();

    expect(res.status).toBe(200);
    const writes = membershipWrites();
    expect(writes).toHaveLength(1);
    expect(writes[0].payload).toMatchObject({ role: "admin" });
  });
});
