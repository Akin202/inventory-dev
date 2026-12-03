import Link from "next/link";
import { AlertTriangle, CalendarClock } from "lucide-react";
import { formatMinorAmount } from "@/lib/money";
import { RENEWAL_WINDOW_DAYS, type UpcomingRenewal } from "@/lib/renewals";

export interface RenewalItem {
  id: string;
  vendor_name: string;
  plan_name: string;
  amount_minor: number;
  currency: string;
  renewal_date: string | null;
  status: string;
  auto_renew: boolean;
}

function whenLabel(days: number): string {
  if (days < -1) return `${Math.abs(days)} days overdue`;
  if (days === -1) return "1 day overdue";
  if (days === 0) return "renews today";
  if (days === 1) return "renews tomorrow";
  return `in ${days} days`;
}

/** Overdue and due-soon renewals, most urgent first. Renders nothing when all clear. */
export function RenewalsPanel({
  renewals,
  showLedgerLink = false,
}: {
  renewals: Array<UpcomingRenewal<RenewalItem>>;
  showLedgerLink?: boolean;
}) {
  if (renewals.length === 0) {
    return null;
  }
  const overdueCount = renewals.filter((r) => r.state === "overdue").length;

  return (
    <section
      aria-labelledby="renewals-heading"
      className="glass border-warning/30 !bg-warning-soft p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="renewals-heading" className="inline-flex items-center gap-2 text-sm font-semibold text-fg">
          <CalendarClock className="h-4 w-4 text-warning-fg" aria-hidden />
          Renewals in the next {RENEWAL_WINDOW_DAYS} days
          {overdueCount > 0 ? (
            <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger-fg">
              {overdueCount} overdue
            </span>
          ) : null}
        </h2>
        {showLedgerLink ? (
          <Link href="/subscriptions" className="text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline">
            Open subscriptions ledger
          </Link>
        ) : null}
      </div>
      <ul className="divide-y divide-border/60">
        {renewals.map(({ item, state, days }) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <span className="font-medium text-fg">{item.vendor_name}</span>{" "}
              <span className="text-xs text-fg-muted">{item.plan_name}</span>
              {!item.auto_renew ? (
                <span className="ml-2 text-xs text-warning-fg">manual renewal</span>
              ) : null}
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono text-fg">{formatMinorAmount(item.amount_minor, item.currency)}</span>
              <span
                className={
                  state === "overdue"
                    ? "inline-flex items-center gap-1 font-medium text-danger-fg"
                    : "text-warning-fg"
                }
              >
                {state === "overdue" ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> : null}
                {whenLabel(days)} · {item.renewal_date}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
