import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_PROJECT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACCOUNT_ID = "66666666-6666-4666-8666-666666666666";

type Role = "admin" | "developer";
const state = {
  user: { id: "user-1", email: "dev@flagiq.org" } as { id: string; email: string } | null,
  role: "developer" as Role | null,
  /** project_id → can_reveal_secrets for the signed-in user */
  assignments: {} as Record<string, boolean>,
  /** account → projects it is linked to */
  accountLinks: { [ACCOUNT_ID]: [PROJECT_ID] } as Record<string, string[]>,
  ops: [] as Op[],
};

const respond: Responder = (op) => {
  switch (op.table) {
    case "org_memberships":
      return ok(
        state.role
          ? { org_id: ORG_ID, role: state.role, organizations: { id: ORG_ID, name: "FlagIQ", slug: "flagiq" } }
          : null,
      );
    case "projects":
      return ok(
        filterValue(op, "id") === PROJECT_ID && filterValue(op, "org_id") === ORG_ID
          ? { id: PROJECT_ID, org_id: ORG_ID }
          : null,
      );
    case "project_memberships": {
      const single = filterValue(op, "project_id");
      if (typeof single === "string") {
        return ok(single in state.assignments ? { can_reveal_secrets: state.assignments[single] } : null);
      }
      const ids = (filterValue(op, "project_id") ?? op.filters.find(([n]) => n === "in")?.[2]) as string[];
      return ok(
        ids
          .filter((id) => id in state.assignments)
          .map((id) => ({ project_id: id, can_reveal_secrets: state.assignments[id] })),
      );
    }
    case "project_accounts": {
      const accounts = op.filters.find(([n, c]) => n === "in" && c === "account_id")?.[2] as string[];
      return ok(
        accounts.flatMap((a) => (state.accountLinks[a] ?? []).map((p) => ({ account_id: a, project_id: p }))),
      );
    }
    default:
      return ok();
  }
};

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: {
      getUser: async () =>
        state.user ? { data: { user: state.user }, error: null } : { data: { user: null }, error: { message: "no session" } },
    },
  }),
}));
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

const { requireSessionUser, requireOrgAdmin, requireProjectAccess, requireAccountRevealAccess } = await import(
  "@/lib/auth/rbac"
);

beforeEach(() => {
  state.user = { id: "user-1", email: "dev@flagiq.org" };
  state.role = "developer";
  state.assignments = {};
  state.ops = [];
});

describe("session and org guards", () => {
  it("rejects a request with no session as 401", async () => {
    state.user = null;
    await expect(requireSessionUser()).rejects.toMatchObject({ status: 401 });
  });

  it("rejects a signed-in user with no workspace as 403", async () => {
    state.role = null;
    await expect(requireOrgAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("keeps developers out of admin-only actions", async () => {
    await expect(requireOrgAdmin()).rejects.toMatchObject({ status: 403 });
    state.role = "admin";
    await expect(requireOrgAdmin()).resolves.toMatchObject({ orgId: ORG_ID, role: "admin" });
  });
});

describe("requireProjectAccess", () => {
  it("only finds projects inside the caller's own workspace", async () => {
    state.role = "admin";
    await expect(requireProjectAccess(OTHER_PROJECT_ID)).rejects.toMatchObject({ status: 404 });
    const lookup = state.ops.find((o) => o.table === "projects");
    expect(filterValue(lookup!, "org_id")).toBe(ORG_ID);
  });

  it("lets an admin in without an assignment", async () => {
    state.role = "admin";
    await expect(requireProjectAccess(PROJECT_ID, { requireSecretReveal: true })).resolves.toMatchObject({
      projectId: PROJECT_ID,
    });
  });

  it("keeps an unassigned developer out", async () => {
    await expect(requireProjectAccess(PROJECT_ID)).rejects.toMatchObject({ status: 403 });
  });

  it("lets an assigned developer read but not reveal when reveal is off", async () => {
    state.assignments[PROJECT_ID] = false;
    await expect(requireProjectAccess(PROJECT_ID)).resolves.toMatchObject({ projectId: PROJECT_ID });
    await expect(requireProjectAccess(PROJECT_ID, { requireSecretReveal: true })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("lets an assigned developer reveal when reveal is on", async () => {
    state.assignments[PROJECT_ID] = true;
    await expect(requireProjectAccess(PROJECT_ID, { requireSecretReveal: true })).resolves.toMatchObject({
      projectId: PROJECT_ID,
    });
  });
});

describe("requireAccountRevealAccess", () => {
  it("lets a developer reveal a login through a project they can reveal on", async () => {
    state.assignments[PROJECT_ID] = true;
    await expect(requireAccountRevealAccess(ACCOUNT_ID, ORG_ID)).resolves.toMatchObject({ orgId: ORG_ID });
  });

  it("refuses a developer whose only path to the account has reveal off", async () => {
    state.assignments[PROJECT_ID] = false;
    await expect(requireAccountRevealAccess(ACCOUNT_ID, ORG_ID)).rejects.toMatchObject({ status: 403 });
  });

  it("refuses a developer assigned to some other project", async () => {
    state.assignments[OTHER_PROJECT_ID] = true;
    await expect(requireAccountRevealAccess(ACCOUNT_ID, ORG_ID)).rejects.toMatchObject({ status: 403 });
  });
});
