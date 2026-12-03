import { redirect } from "next/navigation";
import { TeamManager } from "@/components/team/team-manager";
import { requireOrgAdmin } from "@/lib/auth/rbac";
import { getTeamMembersAndInvites } from "@/lib/inventory-queries";

export default async function TeamPage() {
  let ctx;
  try {
    ctx = await requireOrgAdmin();
  } catch {
    redirect("/");
  }

  const data = await getTeamMembersAndInvites(ctx.orgId);
  return (
    <TeamManager
      members={data.members}
      invites={data.invites}
      currentUserId={ctx.userId}
    />
  );
}
