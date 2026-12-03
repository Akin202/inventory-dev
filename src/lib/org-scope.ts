import "server-only";
import { AppHttpError } from "@/lib/auth/rbac";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/**
 * IDs arriving from the browser must belong to the caller's org before we
 * write rows that reference them (the service-role client bypasses RLS).
 */
export async function assertProjectsInOrg(orgId: string, projectIds: string[]): Promise<void> {
  const unique = [...new Set(projectIds)];
  if (unique.length === 0) {
    return;
  }
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("projects")
    .select("id")
    .eq("org_id", orgId)
    .in("id", unique);

  if (error) {
    throw new Error(`Failed to verify projects: ${error.message}`);
  }
  if ((data ?? []).length !== unique.length) {
    throw new AppHttpError(404, "One or more projects were not found in this workspace");
  }
}

export async function assertAccountInOrg(
  orgId: string,
  accountId: string,
): Promise<{ id: string; label: string }> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("accounts")
    .select("id, label")
    .eq("id", accountId)
    .eq("org_id", orgId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to verify account: ${error.message}`);
  }
  if (!data) {
    throw new AppHttpError(404, "Account not found in this workspace");
  }
  return data as { id: string; label: string };
}

export async function assertUserInOrg(orgId: string, userId: string): Promise<void> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("org_memberships")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to verify member: ${error.message}`);
  }
  if (!data) {
    throw new AppHttpError(404, "That person is not a member of this workspace");
  }
}
