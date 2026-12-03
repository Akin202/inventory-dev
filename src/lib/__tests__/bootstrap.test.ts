import { describe, expect, it } from "vitest";
import { isBootstrapAdminEmail } from "@/lib/bootstrap";

describe("isBootstrapAdminEmail", () => {
  it("allows the configured bootstrap admin email", () => {
    expect(isBootstrapAdminEmail("founder@flagiq.org", "founder@flagiq.org")).toBe(true);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(isBootstrapAdminEmail(" Founder@FlagIQ.org ", "founder@flagiq.org")).toBe(true);
  });

  it("refuses any other signed-in email", () => {
    expect(isBootstrapAdminEmail("stranger@example.com", "founder@flagiq.org")).toBe(false);
  });

  it("refuses everyone when no bootstrap admin is configured", () => {
    expect(isBootstrapAdminEmail("founder@flagiq.org", undefined)).toBe(false);
    expect(isBootstrapAdminEmail("founder@flagiq.org", "")).toBe(false);
  });

  it("refuses an empty session email", () => {
    expect(isBootstrapAdminEmail("", "founder@flagiq.org")).toBe(false);
  });
});
