import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op, type QueryResult } from "@/test/supabase-mock";
import type { SyncEnvDiffItem } from "@/lib/connectors/supabase";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const CONN_ID = "33333333-3333-4333-8333-333333333333";
const ACCOUNT_ID = "66666666-6666-4666-8666-666666666666";
const EXISTING_PROJECT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NEW_PROJECT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const state = {
  ops: [] as Op[],
  writes: [] as Array<Record<string, unknown>>,
  audit: [] as Array<Record<string, unknown>>,
  failLinkFor: null as string | null,
  failKey: null as string | null,
};

function respond(op: Op): QueryResult {
  if (op.table === "projects" && op.kind === "insert") return ok({ id: NEW_PROJECT });
  if (op.table === "project_accounts") {
    const payload = op.payload as { project_id?: string } | undefined;
    if (op.kind === "upsert" && payload?.project_id === state.failLinkFor) {
      return { data: null, error: { message: "unique violation" } };
    }
  }
  return ok();
}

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

const { applySyncItems } = await import("@/lib/connectors/apply-sync");

const diff = (key: string, action: SyncEnvDiffItem["action"], value: string | null = "v"): SyncEnvDiffItem => ({
  key, environment: "production", action, maskedHint: "••", value, isSecret: true,
});

const ctx = {
  orgId: ORG_ID, actorUserId: "admin-1", connectionId: CONN_ID, provider: "vercel" as const,
  accountId: ACCOUNT_ID, dek: Buffer.alloc(32, 1), source: "vercel_sync" as const,
};

const items = [
  {
    name: "Flag Skool",
    matchedProjectId: EXISTING_PROJECT,
    newProjectSlug: "flag-skool-ab12",
    link: { roleLabel: "hosting", externalResourceId: "prj_1", externalResourceUrl: "https://vercel.com/x", notes: null },
    envDiffs: [diff("A", "create"), diff("B", "unchanged"), diff("C", "unreadable_remote", null), diff("D", "update")],
  },
  {
    name: "New Site",
    matchedProjectId: null,
    newProjectSlug: "new-site-cd34",
    newProjectFields: { repo_url: "https://github.com/flagiq/new", prod_url: null },
    link: { roleLabel: "hosting", externalResourceId: "prj_2", externalResourceUrl: "https://vercel.com/y", notes: "Framework: nextjs" },
    envDiffs: [diff("E", "create")],
  },
];

beforeEach(() => {
  state.ops = [];
  state.writes = [];
  state.audit = [];
  state.failLinkFor = null;
  state.failKey = null;
});

describe("applySyncItems", () => {
  it("links or creates each project, writes only changed values, and audits the totals", async () => {
    const res = await applySyncItems(items, ctx);

    expect(res).toEqual({ projectsLinked: 2, varsApplied: 3 });
    expect(state.writes.map((w) => [w.projectId, w.key, w.source, w.linkedAccountId])).toEqual([
      [EXISTING_PROJECT, "A", "vercel_sync", ACCOUNT_ID],
      [EXISTING_PROJECT, "D", "vercel_sync", ACCOUNT_ID],
      [NEW_PROJECT, "E", "vercel_sync", ACCOUNT_ID],
    ]);
    const created = state.ops.find((o) => o.table === "projects" && o.kind === "insert");
    expect(created?.payload).toMatchObject({ org_id: ORG_ID, slug: "new-site-cd34", repo_url: "https://github.com/flagiq/new" });
    const status = state.ops.find((o) => o.table === "provider_connections");
    expect(filterValue(status!, "org_id")).toBe(ORG_ID);
    expect(state.audit).toEqual([
      expect.objectContaining({
        action: "sync.run",
        targetId: CONN_ID,
        metadata: { provider: "vercel", projectsLinked: 2, varsApplied: 3 },
      }),
    ]);
  });

  it("stops on a failed project link instead of ignoring it, and audits what was written", async () => {
    state.failLinkFor = NEW_PROJECT;

    const res = await applySyncItems(items, ctx);

    expect(res).toMatchObject({ projectsLinked: 1, varsApplied: 2, error: expect.stringMatching(/New Site/) });
    expect(state.writes.map((w) => w.key)).toEqual(["A", "D"]);
    expect(state.audit[0]).toMatchObject({ metadata: { projectsLinked: 1, varsApplied: 2, failed: true } });
    const status = state.ops.find((o) => o.table === "provider_connections");
    expect((status?.payload as { last_sync_status: string }).last_sync_status).toMatch(/^Failed/);
  });

  it("audits partial progress when a secret write fails", async () => {
    state.failKey = "D";

    const res = await applySyncItems(items, ctx);

    expect(res).toMatchObject({ projectsLinked: 1, varsApplied: 1, error: expect.stringMatching(/D/) });
    expect(state.audit).toHaveLength(1);
  });
});
