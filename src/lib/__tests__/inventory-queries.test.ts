import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRecordingClient, filterValue, ok, type Op } from "@/test/supabase-mock";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACC_LINKED = "66666666-6666-4666-8666-666666666666";
const ACC_OTHER = "67777777-6666-4666-8666-666666666666";
const CIPHERTEXT = "CIPHERTEXT-must-never-reach-the-page";

const state = { devAssignment: null as null | { can_reveal_secrets: boolean } };

const account = (id: string, label: string) => ({
  id, org_id: ORG_ID, provider: "supabase", label, account_identifier: "ops@flagiq.org", external_id: null,
  dashboard_url: null, owner_user_id: null, notes: null, created_at: "t", updated_at: "t",
  encrypted_credentials: CIPHERTEXT, cred_iv: "IV", cred_tag: "TAG",
});

function respond(op: Op) {
  switch (op.table) {
    case "projects":
      return ok({ id: PROJECT_ID, org_id: ORG_ID, slug: "flag-skool", name: "Flag Skool" });
    case "project_memberships":
      if (filterValue(op, "user_id") !== undefined && op.filters.some(([n]) => n === "in")) {
        return ok(state.devAssignment ? [{ project_id: PROJECT_ID, ...state.devAssignment }] : []);
      }
      if (filterValue(op, "user_id") !== undefined) return ok(state.devAssignment);
      return ok([]);
    case "project_accounts":
      if (filterValue(op, "project_id") === PROJECT_ID) {
        return ok([
          {
            id: "pa-1", org_id: ORG_ID, project_id: PROJECT_ID, account_id: ACC_LINKED, role_label: "Database",
            external_resource_id: null, external_resource_url: null, notes: null, created_at: "t",
            accounts: account(ACC_LINKED, "Main DB"),
          },
        ]);
      }
      return ok([
        { account_id: ACC_LINKED, project_id: PROJECT_ID, role_label: "Database", projects: { id: PROJECT_ID, name: "Flag Skool", slug: "flag-skool" } },
      ]);
    case "accounts":
      return ok([account(ACC_LINKED, "Main DB"), account(ACC_OTHER, "Other")]);
    default:
      return ok([]);
  }
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => createRecordingClient(respond).client,
}));

const { getProjectDetailBySlug, getAccountsList } = await import("@/lib/inventory-queries");

beforeEach(() => {
  state.devAssignment = null;
});

describe("getProjectDetailBySlug", () => {
  it("reduces stored logins to a has_credentials flag", async () => {
    const detail = await getProjectDetailBySlug(ORG_ID, "admin-1", "admin", "flag-skool");

    expect(JSON.stringify(detail)).not.toMatch(/CIPHERTEXT|encrypted_credentials|cred_iv|cred_tag/);
    expect(detail?.linkedAccounts[0]?.account).toMatchObject({ id: ACC_LINKED, has_credentials: true });
    expect(detail?.canRevealSecrets).toBe(true);
  });

  it("hides the project from a developer who isn't assigned to it", async () => {
    expect(await getProjectDetailBySlug(ORG_ID, "dev-1", "developer", "flag-skool")).toBeNull();
  });

  it("carries the developer's reveal switch", async () => {
    state.devAssignment = { can_reveal_secrets: false };
    const detail = await getProjectDetailBySlug(ORG_ID, "dev-1", "developer", "flag-skool");
    expect(detail?.canRevealSecrets).toBe(false);
  });
});

describe("getAccountsList", () => {
  it("never returns ciphertext and marks what each viewer may reveal", async () => {
    state.devAssignment = { can_reveal_secrets: true };

    const forDev = await getAccountsList(ORG_ID, { userId: "dev-1", role: "developer" });
    const forAdmin = await getAccountsList(ORG_ID, { userId: "admin-1", role: "admin" });

    expect(JSON.stringify([forDev, forAdmin])).not.toMatch(/CIPHERTEXT|encrypted_credentials/);
    expect(forDev.map((a) => [a.id, a.can_reveal])).toEqual([
      [ACC_LINKED, true],
      [ACC_OTHER, false],
    ]);
    expect(forAdmin.every((a) => a.can_reveal)).toBe(true);
    expect(forDev[0]?.linkedProjects).toEqual([
      { id: PROJECT_ID, name: "Flag Skool", slug: "flag-skool", role_label: "Database" },
    ]);
  });
});
