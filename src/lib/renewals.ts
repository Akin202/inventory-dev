export const RENEWAL_WINDOW_DAYS = 14;

export type RenewalState = "overdue" | "due_soon" | "later" | "none";

const DAY_MS = 86_400_000;

/** Whole days from `today` to `date`, both "YYYY-MM-DD". Computed in UTC so local time zones can't shift it. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/** Today's date as "YYYY-MM-DD" in Lagos, where the team works. */
export function todayInLagos(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
}

export function classifyRenewal(
  renewalDate: string | null,
  today: string,
  windowDays = RENEWAL_WINDOW_DAYS,
): RenewalState {
  if (!renewalDate) return "none";
  const days = daysUntil(renewalDate, today);
  if (days < 0) return "overdue";
  if (days <= windowDays) return "due_soon";
  return "later";
}

export interface UpcomingRenewal<T> {
  item: T;
  state: "overdue" | "due_soon";
  days: number;
}

/** Live subscriptions that are overdue or renew within the window, most urgent first. */
export function upcomingRenewals<T extends { renewal_date: string | null; status: string }>(
  items: T[],
  today: string,
  windowDays = RENEWAL_WINDOW_DAYS,
): Array<UpcomingRenewal<T>> {
  return items
    .filter((item) => item.status !== "canceled" && item.renewal_date)
    .map((item) => {
      const state = classifyRenewal(item.renewal_date, today, windowDays);
      return { item, state, days: daysUntil(item.renewal_date as string, today) };
    })
    .filter((r): r is UpcomingRenewal<T> => r.state === "overdue" || r.state === "due_soon")
    .sort((a, b) => a.days - b.days);
}
