import "server-only";
import { generateOrgDek, wrapOrgDek } from "@/lib/crypto/secrets";
import { recordAuditEvent } from "@/lib/audit";
import { AppHttpError } from "@/lib/auth/rbac";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/**
 * Only the configured bootstrap admin may create the first workspace.
 * Without this, whoever signs in first on a fresh deploy becomes FlagIQ admin.
 */
export function isBootstrapAdminEmail(
  sessionEmail: string,
  bootstrapAdminEmail: string | undefined,
): boolean {
  const allowed = bootstrapAdminEmail?.trim().toLowerCase();
  const candidate = sessionEmail.trim().toLowerCase();
  return Boolean(allowed) && Boolean(candidate) && candidate === allowed;
}

export function canUserBootstrap(sessionEmail: string): boolean {
  return isBootstrapAdminEmail(sessionEmail, getServerEnv().BOOTSTRAP_ADMIN_EMAIL);
}

export async function canBootstrapInitialOrg(): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  const { count, error } = await admin
    .from("organizations")
    .select("id", { count: "exact", head: true });

  if (error) {
    throw new Error(`Failed to check organization count: ${error.message}`);
  }
  return (count ?? 0) === 0;
}

export async function bootstrapFlagIqOrg(
  userId: string,
  userEmail: string,
  orgName = "FlagIQ",
  orgSlug = "flagiq",
): Promise<{ orgId: string }> {
  if (!canUserBootstrap(userEmail)) {
    throw new AppHttpError(403, "Only the configured bootstrap admin can initialize the workspace.");
  }
  const allowed = await canBootstrapInitialOrg();
  if (!allowed) {
    throw new AppHttpError(403, "Workspace already initialized. Ask an admin for an invite link.");
  }

  const admin = createAdminSupabaseClient();
  const orgId = crypto.randomUUID();
  const dek = generateOrgDek();
  const wrapped = wrapOrgDek(dek, orgId);

  const { error: orgError } = await admin.from("organizations").insert({
    id: orgId,
    name: orgName,
    slug: orgSlug,
    encrypted_dek: wrapped.encryptedDek,
    dek_iv: wrapped.iv,
    dek_tag: wrapped.authTag,
    key_version: wrapped.keyVersion,
  });

  if (orgError) {
    throw new Error(`Failed to initialize organization: ${orgError.message}`);
  }

  const { error: memError } = await admin.from("org_memberships").insert({
    org_id: orgId,
    user_id: userId,
    role: "admin",
  });

  if (memError) {
    // An org with no admin can never be entered or re-bootstrapped, so undo it.
    const { error: rollbackError } = await admin.from("organizations").delete().eq("id", orgId);
    const rollbackNote = rollbackError ? ` (rollback also failed: ${rollbackError.message})` : "";
    throw new Error(`Failed to create owner membership: ${memError.message}${rollbackNote}`);
  }

  await recordAuditEvent({
    orgId,
    actorUserId: userId,
    action: "org.bootstrap",
    targetType: "organization",
    targetId: orgId,
    metadata: { orgSlug },
  });

  return { orgId };
}
