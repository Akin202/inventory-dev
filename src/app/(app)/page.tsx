import { ProjectsBoard } from "@/components/projects/projects-board";
import { RenewalsPanel } from "@/components/subscriptions/renewals-panel";
import { requireOrgContext } from "@/lib/auth/rbac";
import { getOrgOverviewData, getSubscriptionsList } from "@/lib/inventory-queries";
import { todayInLagos, upcomingRenewals } from "@/lib/renewals";

export default async function HomePage() {
  const ctx = await requireOrgContext();
  const [data, subs] = await Promise.all([
    getOrgOverviewData(ctx.orgId, ctx.userId, ctx.role),
    getSubscriptionsList(ctx.orgId),
  ]);

  return (
    <div className="space-y-6">
      <RenewalsPanel renewals={upcomingRenewals(subs.subscriptions, todayInLagos())} showLedgerLink />
      <ProjectsBoard
        projects={data.projects}
        accountsCount={data.accountsCount}
        subscriptionsCount={data.subscriptionsCount}
        envVarsCount={data.envVarsCount}
        role={ctx.role}
      />
    </div>
  );
}
