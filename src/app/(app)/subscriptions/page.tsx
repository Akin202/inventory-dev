import { RenewalsPanel } from "@/components/subscriptions/renewals-panel";
import { SubscriptionsLedger } from "@/components/subscriptions/subscriptions-ledger";
import { requireOrgContext } from "@/lib/auth/rbac";
import { getSubscriptionsList } from "@/lib/inventory-queries";
import { todayInLagos, upcomingRenewals } from "@/lib/renewals";

export default async function SubscriptionsPage() {
  const ctx = await requireOrgContext();
  const data = await getSubscriptionsList(ctx.orgId);
  const today = todayInLagos();

  return (
    <div className="space-y-6">
      <RenewalsPanel renewals={upcomingRenewals(data.subscriptions, today)} />
      <SubscriptionsLedger
        subscriptions={data.subscriptions}
        accounts={data.accounts}
        projects={data.projects}
        role={ctx.role}
        today={today}
      />
    </div>
  );
}
