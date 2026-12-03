import "server-only";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { OrgRole } from "@/types/database";

export class AppHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AppHttpError";
    this.status = status;
  }
}

export interface SessionContext {
  userId: string;
  email: string;
}

export interface OrgAuthContext extends SessionContext {
  orgId: string;
  orgSlug: string;
  orgName: string;
  role: OrgRole;
}

export interface ProjectMembershipPolicyInput {
  orgRole: OrgRole;
  membership: { can_reveal_secrets: boolean } | null;
  requireSecretReveal?: boolean;
}

export function assertOrgAdminRole(role: OrgRole): void {
  if (role !== "admin") {
    throw new AppHttpError(403, "Admin role is required for this action");
  }
}

export function assertProjectAccessPolicy(input: ProjectMembershipPolicyInput): void {
  if (input.orgRole === "admin") {
    return;
  }
  if (!input.membership) {
    throw new AppHttpError(403, "You are not assigned to this project");
  }
  if (input.requireSecretReveal && !input.membership.can_reveal_secrets) {
    throw new AppHttpError(403, "Secret reveal permission is disabled for your assignment");
  }
}

export interface AccountRevealPolicyInput {
  orgRole: OrgRole;
  /** The user's assignments on every project this account is linked to. */
  assignments: Array<{ can_reveal_secrets: boolean }>;
}

/**
 * Admins may reveal any account login. A developer may reveal a login only
 * through a project they are assigned to with secret reveal switched on.
 */
export function assertAccountRevealPolicy(input: AccountRevealPolicyInput): void {
  if (input.orgRole === "admin") {
    return;
  }
  if (!input.assignments.some((a) => a.can_reveal_secrets)) {
    throw new AppHttpError(
      403,
      "You can reveal this login only through a project you are assigned to with secret access",
    );
  }
}

export async function requireSessionUser(): Promise<SessionContext> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new AppHttpError(401, "Authentication required");
  }
  return {
    userId: data.user.id,
    email: data.user.email ?? "",
  };
}

export async function requireOrgContext(preferredOrgId?: string): Promise<OrgAuthContext> {
  const session = await requireSessionUser();
  const admin = createAdminSupabaseClient();

  let query = admin
    .from("org_memberships")
    .select("org_id, role, organizations!inner(id, name, slug)")
    .eq("user_id", session.userId);

  if (preferredOrgId) {
    query = query.eq("org_id", preferredOrgId);
  }

  const { data, error } = await query.order("created_at", { ascending: true }).limit(1).maybeSingle();

  if (error || !data) {
    throw new AppHttpError(403, "You do not belong to an organization yet");
  }

  const org = Array.isArray(data.organizations) ? data.organizations[0] : data.organizations;
  if (!org) {
    throw new AppHttpError(403, "Organization context missing");
  }

  return {
    ...session,
    orgId: org.id as string,
    orgName: org.name as string,
    orgSlug: org.slug as string,
    role: data.role as OrgRole,
  };
}

export async function requireOrgAdmin(preferredOrgId?: string): Promise<OrgAuthContext> {
  const ctx = await requireOrgContext(preferredOrgId);
  assertOrgAdminRole(ctx.role);
  return ctx;
}

export async function requireProjectAccess(
  projectId: string,
  options?: { orgId?: string; requireSecretReveal?: boolean },
): Promise<OrgAuthContext & { projectId: string }> {
  const ctx = await requireOrgContext(options?.orgId);
  const admin = createAdminSupabaseClient();

  const { data: project, error: projError } = await admin
    .from("projects")
    .select("id, org_id")
    .eq("id", projectId)
    .eq("org_id", ctx.orgId)
    .maybeSingle();

  if (projError || !project) {
    throw new AppHttpError(404, "Project not found");
  }

  if (ctx.role === "admin") {
    return { ...ctx, projectId: project.id as string };
  }

  const { data: membership } = await admin
    .from("project_memberships")
    .select("can_reveal_secrets")
    .eq("project_id", project.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();

  assertProjectAccessPolicy({
    orgRole: ctx.role,
    membership: membership as { can_reveal_secrets: boolean } | null,
    requireSecretReveal: options?.requireSecretReveal,
  });

  return { ...ctx, projectId: project.id as string };
}

/**
 * Developers' assignments on the projects linked to each account, keyed by
 * account id. Admins don't need this (they can reveal everything).
 */
export async function loadAccountAssignments(
  orgId: string,
  userId: string,
  accountIds: string[],
): Promise<Map<string, Array<{ can_reveal_secrets: boolean }>>> {
  const result = new Map<string, Array<{ can_reveal_secrets: boolean }>>();
  if (accountIds.length === 0) {
    return result;
  }
  const admin = createAdminSupabaseClient();

  const { data: links, error: linkError } = await admin
    .from("project_accounts")
    .select("account_id, project_id")
    .eq("org_id", orgId)
    .in("account_id", accountIds);
  if (linkError) {
    throw new Error(`Failed to load account links: ${linkError.message}`);
  }

  const projectIds = [...new Set((links ?? []).map((l) => l.project_id as string))];
  if (projectIds.length === 0) {
    return result;
  }

  const { data: memberships, error: memError } = await admin
    .from("project_memberships")
    .select("project_id, can_reveal_secrets")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .in("project_id", projectIds);
  if (memError) {
    throw new Error(`Failed to load project assignments: ${memError.message}`);
  }

  for (const link of links ?? []) {
    const membership = (memberships ?? []).find((m) => m.project_id === link.project_id);
    if (!membership) continue;
    const accountId = link.account_id as string;
    result.set(accountId, [
      ...(result.get(accountId) ?? []),
      { can_reveal_secrets: Boolean(membership.can_reveal_secrets) },
    ]);
  }
  return result;
}

export async function requireAccountRevealAccess(
  accountId: string,
  orgId: string,
): Promise<OrgAuthContext> {
  const ctx = await requireOrgContext(orgId);
  if (ctx.role === "admin") {
    return ctx;
  }
  const assignments = await loadAccountAssignments(ctx.orgId, ctx.userId, [accountId]);
  assertAccountRevealPolicy({ orgRole: ctx.role, assignments: assignments.get(accountId) ?? [] });
  return ctx;
}
