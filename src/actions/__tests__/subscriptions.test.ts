import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op, type Responder } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const SUB_ID = "77777777-7777-4777-8777-777777777777";
const PROJECT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROJECT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FOREIGN_PROJECT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const state = {
  ops: [] as Op[],
  audit: [] as Array<Record<string, unknown>>,
  orgProjects: [PROJECT_A, PROJECT_B],
  existingLinks: [] as string[],
  isAdmin: true,
};

const respond: Responder = (op) => {
  if (op.table === "projects" && op.kind === "select") {
    const asked = (filterValue(op, "id") as string[]) ?? [];
    return ok(asked.filter((id) => state.orgProjects.includes(id)).map((id) => ({ id })));
  }
  if (op.table === "subscriptions" && op.kind === "select") {
    return ok(filterValue(op, "id") === SUB_ID ? { id: SUB_ID, vendor_name: "Vercel" } : null);
  }
  if (op.table === "subscriptions" && op.kind === "insert") return ok({ id: SUB_ID });
  if (op.table === "project_subscriptions" && op.kind === "select") {
    return ok(state.existingLinks.map((project_id) => ({ project_id })));
  }
  return ok();
};

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => {
    const { client, ops } = createRecordingClient(respond);
    const from = client.from;
    return {
      from: (table: string) => {
        const b = from(table);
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
    requireOrgAdmin: async () => {
      if (!state.isAdmin) throw new actual.AppHttpError(403, "Admin role is required");
      return { userId: "user-1", email: "a@flagiq.org", orgId: ORG_ID, orgSlug: "flagiq", orgName: "FlagIQ", role: "admin" };
    },
  };
});

vi.mock("@/lib/audit", () => ({
  recordAuditEvent: async (evt: Record<string, unknown>) => {
    state.audit.push(evt);
  },
}));

const baseInput = {
  vendorName: "Vercel",
  planName: "Pro",
  billingCycle: "monthly",
  amountMajor: "20.00",
  currency: "USD",
  renewalDate: "2027-01-01",
  autoRenew: true,
  status: "active",
};

function writes(table: string, kind: Op["kind"]): Op[] {
  return state.ops.filter((op) => op.table === table && op.kind === kind);
}

describe("subscription actions", () => {
  beforeEach(() => {
    state.ops = [];
    state.audit = [];
    state.existingLinks = [];
    state.isAdmin = true;
  });

  it("refuses to link a subscription to a project outside the org", async () => {
    const { createSubscriptionAction } = await import("@/actions/subscriptions");

    const res = await createSubscriptionAction({ ...baseInput, projectIds: [PROJECT_A, FOREIGN_PROJECT] });

    expect(res.ok).toBe(false);
    expect(writes("subscriptions", "insert")).toHaveLength(0);
    expect(writes("project_subscriptions", "insert")).toHaveLength(0);
  });

  it("creates the subscription in minor units and links in-org projects", async () => {
    const { createSubscriptionAction } = await import("@/actions/subscriptions");

    const res = await createSubscriptionAction({ ...baseInput, projectIds: [PROJECT_A] });

    expect(res.ok).toBe(true);
    expect(writes("subscriptions", "insert")[0]?.payload).toMatchObject({ amount_minor: 2000, org_id: ORG_ID });
    expect(writes("project_subscriptions", "insert")[0]?.payload).toEqual([
      { org_id: ORG_ID, project_id: PROJECT_A, subscription_id: SUB_ID },
    ]);
  });

  it("updates a subscription and syncs its project links to exactly the given set", async () => {
    state.existingLinks = [PROJECT_A];
    const { updateSubscriptionAction } = await import("@/actions/subscriptions");

    const res = await updateSubscriptionAction(SUB_ID, { ...baseInput, amountMajor: "25", projectIds: [PROJECT_B] });

    expect(res.ok).toBe(true);
    const update = writes("subscriptions", "update")[0];
    expect(update?.payload).toMatchObject({ amount_minor: 2500 });
    expect(filterValue(update as Op, "org_id")).toBe(ORG_ID);
    const removed = writes("project_subscriptions", "delete")[0];
    expect(filterValue(removed as Op, "project_id")).toEqual([PROJECT_A]);
    expect(writes("project_subscriptions", "insert")[0]?.payload).toEqual([
      { org_id: ORG_ID, project_id: PROJECT_B, subscription_id: SUB_ID },
    ]);
    expect(state.audit.map((e) => e.action)).toContain("subscription.update");
  });

  it("links and unlinks a single project from the project page", async () => {
    const { linkSubscriptionToProjectAction, unlinkSubscriptionFromProjectAction } = await import(
      "@/actions/subscriptions"
    );

    expect((await linkSubscriptionToProjectAction({ projectId: PROJECT_A, subscriptionId: SUB_ID })).ok).toBe(true);
    expect(writes("project_subscriptions", "upsert")).toHaveLength(1);

    expect((await unlinkSubscriptionFromProjectAction({ projectId: PROJECT_A, subscriptionId: SUB_ID })).ok).toBe(true);
    const del = writes("project_subscriptions", "delete")[0] as Op;
    expect(filterValue(del, "project_id")).toBe(PROJECT_A);
    expect(filterValue(del, "org_id")).toBe(ORG_ID);
    expect(state.audit.map((e) => e.action)).toEqual(["subscription.link", "subscription.unlink"]);
  });

  it("refuses to link a project from another org", async () => {
    const { linkSubscriptionToProjectAction } = await import("@/actions/subscriptions");

    const res = await linkSubscriptionToProjectAction({ projectId: FOREIGN_PROJECT, subscriptionId: SUB_ID });

    expect(res.ok).toBe(false);
    expect(writes("project_subscriptions", "upsert")).toHaveLength(0);
  });

  it("audits subscription deletion", async () => {
    const { deleteSubscriptionAction } = await import("@/actions/subscriptions");

    expect((await deleteSubscriptionAction(SUB_ID)).ok).toBe(true);
    expect(state.audit.map((e) => e.action)).toContain("subscription.delete");
  });

  it("blocks developers from every subscription write", async () => {
    state.isAdmin = false;
    const actions = await import("@/actions/subscriptions");

    const results = await Promise.all([
      actions.createSubscriptionAction({ ...baseInput, projectIds: [] }),
      actions.updateSubscriptionAction(SUB_ID, { ...baseInput, projectIds: [] }),
      actions.deleteSubscriptionAction(SUB_ID),
      actions.linkSubscriptionToProjectAction({ projectId: PROJECT_A, subscriptionId: SUB_ID }),
    ]);

    expect(results.every((r) => !r.ok)).toBe(true);
    expect(state.ops.filter((op) => op.kind !== "select")).toHaveLength(0);
  });
});
