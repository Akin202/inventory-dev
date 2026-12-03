import { redirect } from "next/navigation";
import { AppShell, type SearchableItem } from "@/components/app-shell";
import { BootstrapWorkspaceCard } from "@/components/auth/bootstrap-workspace-card";
import { isNoOrgError, isSignedOutError } from "@/lib/auth/guard-errors";
import { requireOrgContext, requireSessionUser } from "@/lib/auth/rbac";
import { canBootstrapInitialOrg, canUserBootstrap } from "@/lib/bootstrap";
import { getAccountsList, getOrgOverviewData, getSubscriptionsList } from "@/lib/inventory-queries";
import { providerLabel } from "@/lib/providers";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Only a missing session goes to /login. Any other failure is rethrown so it
  // shows as an error page: /login sends signed-in users straight back here.
  let session;
  try {
    session = await requireSessionUser();
  } catch (err) {
    if (isSignedOutError(err)) redirect("/login");
    throw err;
  }

  let ctx;
  try {
    ctx = await requireOrgContext();
  } catch (err) {
    if (isNoOrgError(err)) {
      const canBootstrap = canUserBootstrap(session.email) && (await canBootstrapInitialOrg());
      return <BootstrapWorkspaceCard userEmail={session.email} canBootstrap={canBootstrap} />;
    }
    if (isSignedOutError(err)) redirect("/login");
    throw err;
  }

  const [overview, accounts, subsData] = await Promise.all([
    getOrgOverviewData(ctx.orgId, ctx.userId, ctx.role),
    getAccountsList(ctx.orgId),
    getSubscriptionsList(ctx.orgId),
  ]);

  const searchItems: SearchableItem[] = [
    ...overview.projects.map((p) => ({
      id: p.id,
      kind: "project" as const,
      title: p.name,
      subtitle: `${p.status} · ${p.linkedAccounts.map((a) => `${providerLabel(a.provider)}: ${a.external_resource_id ?? a.label}`).join(", ") || p.slug}`,
      href: `/projects/${p.slug}`,
    })),
    ...accounts.map((a) => ({
      id: a.id,
      kind: "account" as const,
      title: `${providerLabel(a.provider)} · ${a.label}`,
      subtitle: a.account_identifier,
      provider: a.provider,
      href: "/accounts",
    })),
    ...subsData.subscriptions.map((s) => ({
      id: s.id,
      kind: "subscription" as const,
      title: `${s.vendor_name} (${s.plan_name})`,
      subtitle: `${s.currency} · ${s.billing_cycle}`,
      href: "/subscriptions",
    })),
  ];

  return (
    <AppShell
      orgName={ctx.orgName}
      userEmail={ctx.email}
      role={ctx.role}
      searchItems={searchItems}
    >
      {children}
    </AppShell>
  );
}
