import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NavRail } from "@/components/shell/nav-rail";

const pathnameMock = vi.fn<() => string>();

vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock(),
}));

function navLinks() {
  return within(screen.getByRole("navigation", { name: "Main navigation" })).getAllByRole("link");
}

describe("NavRail", () => {
  it("shows only the member sections to a developer", () => {
    pathnameMock.mockReturnValue("/");
    render(<NavRail role="developer" />);

    expect(navLinks().map((link) => link.getAttribute("aria-label"))).toEqual([
      "Projects",
      "Accounts",
      "Subscriptions",
    ]);
  });

  it("adds Sync, Team and Audit for an admin", () => {
    pathnameMock.mockReturnValue("/");
    render(<NavRail role="admin" />);

    expect(navLinks()).toHaveLength(6);
    expect(screen.getByRole("link", { name: "Audit" }).getAttribute("href")).toBe("/audit");
  });

  it("marks Projects as the current page on a project detail route", () => {
    pathnameMock.mockReturnValue("/projects/flag-school");
    render(<NavRail role="admin" />);

    expect(screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Accounts" }).hasAttribute("aria-current")).toBe(false);
  });

  it("marks a section current on its nested routes", () => {
    pathnameMock.mockReturnValue("/subscriptions");
    render(<NavRail role="developer" />);

    expect(screen.getByRole("link", { name: "Subscriptions" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Projects" }).hasAttribute("aria-current")).toBe(false);
  });
});
