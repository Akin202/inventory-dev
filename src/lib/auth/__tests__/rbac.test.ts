import { describe, expect, it } from "vitest";
import {
  AppHttpError,
  assertAccountRevealPolicy,
  assertOrgAdminRole,
  assertProjectAccessPolicy,
} from "@/lib/auth/rbac";

describe("RBAC policy enforcement", () => {
  it("allows admins across all org actions and project secret reveals", () => {
    expect(() => assertOrgAdminRole("admin")).not.toThrow();
    expect(() =>
      assertProjectAccessPolicy({
        orgRole: "admin",
        membership: null,
        requireSecretReveal: true,
      }),
    ).not.toThrow();
  });

  it("blocks developers from admin-only actions with 403", () => {
    expect(() => assertOrgAdminRole("developer")).toThrow(AppHttpError);
    try {
      assertOrgAdminRole("developer");
    } catch (err) {
      expect(err).toBeInstanceOf(AppHttpError);
      expect((err as AppHttpError).status).toBe(403);
    }
  });

  it("blocks unassigned developers from accessing project or secrets", () => {
    expect(() =>
      assertProjectAccessPolicy({
        orgRole: "developer",
        membership: null,
        requireSecretReveal: false,
      }),
    ).toThrow(/not assigned/i);
  });

  it("allows assigned developer metadata read, but blocks reveal when can_reveal_secrets is false", () => {
    expect(() =>
      assertProjectAccessPolicy({
        orgRole: "developer",
        membership: { can_reveal_secrets: false },
        requireSecretReveal: false,
      }),
    ).not.toThrow();

    expect(() =>
      assertProjectAccessPolicy({
        orgRole: "developer",
        membership: { can_reveal_secrets: false },
        requireSecretReveal: true,
      }),
    ).toThrow(/disabled/i);

    expect(() =>
      assertProjectAccessPolicy({
        orgRole: "developer",
        membership: { can_reveal_secrets: true },
        requireSecretReveal: true,
      }),
    ).not.toThrow();
  });
});

describe("assertAccountRevealPolicy", () => {
  it("lets admins reveal any account login", () => {
    expect(() => assertAccountRevealPolicy({ orgRole: "admin", assignments: [] })).not.toThrow();
  });

  it("lets a developer reveal a login linked to a project they can reveal secrets on", () => {
    expect(() =>
      assertAccountRevealPolicy({
        orgRole: "developer",
        assignments: [{ can_reveal_secrets: false }, { can_reveal_secrets: true }],
      }),
    ).not.toThrow();
  });

  it("blocks a developer whose assignments are all metadata-only", () => {
    expect(() =>
      assertAccountRevealPolicy({
        orgRole: "developer",
        assignments: [{ can_reveal_secrets: false }],
      }),
    ).toThrow(AppHttpError);
  });

  it("blocks a developer not assigned to any project using the account", () => {
    try {
      assertAccountRevealPolicy({ orgRole: "developer", assignments: [] });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppHttpError);
      expect((err as AppHttpError).status).toBe(403);
    }
  });
});
