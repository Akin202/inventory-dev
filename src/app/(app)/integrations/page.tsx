import { redirect } from "next/navigation";
import { IntegrationsPanel } from "@/components/integrations/integrations-panel";
import { requireOrgAdmin } from "@/lib/auth/rbac";
import { getConnectorSummaries } from "@/lib/inventory-queries";

export default async function IntegrationsPage() {
  let ctx;
  try {
    ctx = await requireOrgAdmin();
  } catch {
    redirect("/");
  }

  const connections = await getConnectorSummaries(ctx.orgId);
  return <IntegrationsPanel connections={connections} />;
}
