import { describe, expect, it } from "vitest";
import {
  formatMinorAmount,
  minorToMajorInput,
  monthlyEquivalentMinor,
  parseMajorToMinor,
  sumMonthlyBurnByCurrency,
} from "@/lib/money";

describe("money helpers", () => {
  it("formats NGN kobo and USD cents without float drift", () => {
    expect(formatMinorAmount(2500000, "NGN")).toBe("₦25,000");
    expect(formatMinorAmount(2050, "USD")).toBe("$20.50");
    expect(formatMinorAmount(0, "NGN")).toBe("₦0");
  });

  it("rejects negative or non-integer minor amounts", () => {
    expect(() => formatMinorAmount(-100, "NGN")).toThrow();
    expect(() => formatMinorAmount(12.5, "USD")).toThrow();
  });

  it("parses major decimal input into exact integer minor units", () => {
    expect(parseMajorToMinor("25,000")).toBe(2500000);
    expect(parseMajorToMinor("19.99")).toBe(1999);
    expect(parseMajorToMinor("0.5")).toBe(50);
    expect(() => parseMajorToMinor("-10")).toThrow();
    expect(() => parseMajorToMinor("10.999")).toThrow();
  });

  it("computes monthly burn by currency excluding canceled plans", () => {
    const totals = sumMonthlyBurnByCurrency([
      { amount_minor: 2000, currency: "USD", billing_cycle: "monthly", status: "active" },
      { amount_minor: 12000, currency: "USD", billing_cycle: "yearly", status: "active" },
      { amount_minor: 2500000, currency: "NGN", billing_cycle: "monthly", status: "canceling" },
      { amount_minor: 999900, currency: "NGN", billing_cycle: "monthly", status: "canceled" },
    ]);

    expect(totals).toEqual({ USD: 3000, NGN: 2500000 });
    expect(monthlyEquivalentMinor(12000, "yearly")).toBe(1000);
    expect(monthlyEquivalentMinor(5000, "one_time")).toBe(0);
  });
});

describe("minorToMajorInput", () => {
  it("turns minor units back into an editable amount without float drift", () => {
    expect(minorToMajorInput(2050)).toBe("20.50");
    expect(minorToMajorInput(2500000)).toBe("25000");
    expect(minorToMajorInput(5)).toBe("0.05");
    expect(minorToMajorInput(0)).toBe("0");
  });

  it("round-trips through parseMajorToMinor", () => {
    for (const minor of [1, 99, 100, 123456789, 2050]) {
      expect(parseMajorToMinor(minorToMajorInput(minor))).toBe(minor);
    }
  });
});
