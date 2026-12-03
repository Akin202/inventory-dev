import { describe, expect, it } from "vitest";
import { AppHttpError } from "@/lib/auth/rbac";
import { isSignedOutError, isNoOrgError } from "@/lib/auth/guard-errors";

describe("isSignedOutError", () => {
  it("is true only for a 401 AppHttpError", () => {
    expect(isSignedOutError(new AppHttpError(401, "Authentication required"))).toBe(true);
  });

  it("is false for a 403 AppHttpError", () => {
    expect(isSignedOutError(new AppHttpError(403, "No org"))).toBe(false);
  });

  it("is false for a config error, so it surfaces instead of looping via /login", () => {
    const err = new Error("Invalid server environment configuration: ENCRYPTION_MASTER_KEY");
    expect(isSignedOutError(err)).toBe(false);
  });

  it("is false for non-Error values", () => {
    expect(isSignedOutError("boom")).toBe(false);
    expect(isSignedOutError(undefined)).toBe(false);
  });
});

describe("isNoOrgError", () => {
  it("is true only for a 403 AppHttpError", () => {
    expect(isNoOrgError(new AppHttpError(403, "No org"))).toBe(true);
    expect(isNoOrgError(new AppHttpError(401, "Signed out"))).toBe(false);
    expect(isNoOrgError(new Error("db down"))).toBe(false);
  });
});
