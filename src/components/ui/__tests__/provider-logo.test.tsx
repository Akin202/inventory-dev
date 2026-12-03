import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProviderBadge, ProviderLogo } from "@/components/ui/provider-logo";

describe("ProviderLogo", () => {
  it("renders the self-hosted brand mark for a branded provider", () => {
    const { container } = render(<ProviderLogo provider="github" />);
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toContain("/providers/github.svg");
    expect(img?.getAttribute("alt")).toBe("");
  });

  it("renders an icon instead of an image for unbranded providers", () => {
    for (const provider of ["domain", "other", "something-new"]) {
      const { container, unmount } = render(<ProviderLogo provider={provider} />);
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("svg")).not.toBeNull();
      unmount();
    }
  });

  it("never emits an inline style attribute, which the production CSP blocks", () => {
    for (const provider of ["github", "domain", "other"]) {
      for (const size of ["xs", "sm", "md", "lg"] as const) {
        const { container, unmount } = render(<ProviderLogo provider={provider} size={size} />);
        expect(container.querySelector("[style]")).toBeNull();
        unmount();
      }
    }
  });

  it("is hidden from assistive tech because the name is always rendered beside it", () => {
    const { container } = render(<ProviderLogo provider="supabase" />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("ProviderBadge", () => {
  it("shows the display name by default", () => {
    const { getByText } = render(<ProviderBadge provider="gmail" />);
    expect(getByText("Gmail API")).toBeTruthy();
  });

  it("shows custom text when given children", () => {
    const { getByText } = render(<ProviderBadge provider="paystack">FlagIQ Ltd</ProviderBadge>);
    expect(getByText("FlagIQ Ltd")).toBeTruthy();
  });
});
