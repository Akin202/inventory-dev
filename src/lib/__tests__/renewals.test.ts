import { describe, expect, it } from "vitest";
import { classifyRenewal, daysUntil, upcomingRenewals } from "@/lib/renewals";

const TODAY = "2026-12-03";

describe("daysUntil", () => {
  it("counts whole calendar days between ISO dates, timezone-free", () => {
    expect(daysUntil("2026-12-03", TODAY)).toBe(0);
    expect(daysUntil("2026-12-17", TODAY)).toBe(14);
    expect(daysUntil("2026-12-01", TODAY)).toBe(-2);
    expect(daysUntil("2027-01-01", TODAY)).toBe(29);
  });
});

describe("classifyRenewal", () => {
  it("flags past renewals as overdue", () => {
    expect(classifyRenewal("2026-12-02", TODAY)).toBe("overdue");
  });

  it("flags renewals within 14 days (inclusive) as due soon", () => {
    expect(classifyRenewal("2026-12-03", TODAY)).toBe("due_soon");
    expect(classifyRenewal("2026-12-17", TODAY)).toBe("due_soon");
  });

  it("leaves later or undated renewals alone", () => {
    expect(classifyRenewal("2026-12-18", TODAY)).toBe("later");
    expect(classifyRenewal(null, TODAY)).toBe("none");
  });
});

describe("upcomingRenewals", () => {
  const subs = [
    { id: "a", renewal_date: "2026-12-20", status: "active" },
    { id: "b", renewal_date: "2026-12-10", status: "active" },
    { id: "c", renewal_date: "2026-11-30", status: "active" },
    { id: "d", renewal_date: "2026-12-05", status: "canceled" },
    { id: "e", renewal_date: null, status: "active" },
    { id: "f", renewal_date: "2026-12-04", status: "canceling" },
  ];

  it("lists overdue first, then due soon by date, skipping canceled, undated and later ones", () => {
    const result = upcomingRenewals(subs, TODAY);

    expect(result.map((r) => [r.item.id, r.state, r.days])).toEqual([
      ["c", "overdue", -3],
      ["f", "due_soon", 1],
      ["b", "due_soon", 7],
    ]);
  });
});
