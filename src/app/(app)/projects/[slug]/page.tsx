import { notFound } from "next/navigation";
import { ProjectCommandCenter } from "@/components/projects/project-command-center";
import { requireOrgContext } from "@/lib/auth/rbac";
import { getProjectDetailBySlug } from "@/lib/inventory-queries";
import { todayInLagos } from "@/lib/renewals";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const ctx = await requireOrgContext();
  const detail = await getProjectDetailBySlug(ctx.orgId, ctx.userId, ctx.role, slug);

  if (!detail) {
    notFound();
  }

  return (
    <ProjectCommandCenter
      role={ctx.role}
      project={detail.project}
      canRevealSecrets={detail.canRevealSecrets}
      linkedAccounts={detail.linkedAccounts}
      allAccounts={detail.allAccounts}
      subscriptions={detail.subscriptions}
      allSubscriptions={detail.allSubscriptions}
      today={todayInLagos()}
      envSets={detail.envSets}
      envVars={detail.envVars}
      projectMembers={detail.projectMembers}
      orgMembers={detail.orgMembers}
    />
  );
}
