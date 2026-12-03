import { AccountsRegistry } from "@/components/accounts/accounts-registry";
import { requireOrgContext } from "@/lib/auth/rbac";
import { getAccountsList } from "@/lib/inventory-queries";

export default async function AccountsPage() {
  const ctx = await requireOrgContext();
  const accounts = await getAccountsList(ctx.orgId, { userId: ctx.userId, role: ctx.role });

  return <AccountsRegistry accounts={accounts} role={ctx.role} />;
}
