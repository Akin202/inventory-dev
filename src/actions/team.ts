"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { recordAuditEvent } from "@/lib/audit";
import { requireOrgAdmin, requireSessionUser } from "@/lib/auth/rbac";
import { bootstrapFlagIqOrg } from "@/lib/bootstrap";
import {
  buildSecretAad,
  encryptSecret,
  generateInviteToken,
  hashInviteToken,
} from "@/lib/crypto/secrets";
import { getPublicEnv } from "@/lib/env";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  connectorCreateSchema,
  inviteCreateSchema,
  memberRoleUpdateSchema,
  uuidSchema,
} from "@/lib/validations/schemas";
import type { OrgRole } from "@/types/database";

export async function bootstrapWorkspaceAction(): Promise<ActionResult<{ orgId: string }>> {
  try {
    const session = await requireSessionUser();
    const res = await bootstrapFlagIqOrg(session.userId, session.email);
    revalidatePath("/");
    return { ok: true, data: res };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createInviteAction(
  input: unknown,
): Promise<ActionResult<{ inviteUrl: string }>> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = inviteCreateSchema.parse(input);
    const admin = createAdminSupabaseClient();

    const rawToken = generateInviteToken();
    const tokenHash = hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await admin
      .from("org_invites")
      .insert({
        org_id: ctx.orgId,
        email: parsed.email,
        role: parsed.role,
        token_hash: tokenHash,
        invited_by: ctx.userId,
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message ?? "Failed to create invite" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "member.invite",
      targetType: "org_invite",
      targetId: data.id as string,
      metadata: { email: parsed.email, role: parsed.role },
    });

    const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    revalidatePath("/team");
    return { ok: true, data: { inviteUrl: `${appUrl}/invite/${rawToken}` } };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateMemberRoleAction(
  memberId: string,
  role: OrgRole,
): Promise<ActionResult> {
  try {
    const parsed = memberRoleUpdateSchema.parse({ memberId, role });
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: member } = await admin
      .from("org_memberships")
      .select("id, user_id, role")
      .eq("id", parsed.memberId)
      .eq("org_id", ctx.orgId)
      .maybeSingle();

    if (!member) {
      return { ok: false, error: "Member not found in this workspace" };
    }
    const currentRole = member.role as OrgRole;
    if (currentRole === parsed.role) {
      return { ok: true };
    }

    if (currentRole === "admin") {
      const { data: admins, error: countError } = await admin
        .from("org_memberships")
        .select("id")
        .eq("org_id", ctx.orgId)
        .eq("role", "admin");
      if (countError) {
        return { ok: false, error: countError.message };
      }
      if ((admins ?? []).length <= 1) {
        return { ok: false, error: "This is the last admin. Promote someone else first." };
      }
    }

    const { error } = await admin
      .from("org_memberships")
      .update({ role: parsed.role })
      .eq("id", parsed.memberId)
      .eq("org_id", ctx.orgId);

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "member.role_change",
      targetType: "org_membership",
      targetId: parsed.memberId,
      metadata: { from: currentRole, to: parsed.role, userId: member.user_id },
    });

    revalidatePath("/team");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function revokeInviteAction(inviteId: string): Promise<ActionResult> {
  try {
    const id = uuidSchema.parse(inviteId);
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: revoked, error } = await admin
      .from("org_invites")
      .delete()
      .eq("id", id)
      .eq("org_id", ctx.orgId)
      .select("id, email")
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!revoked) {
      return { ok: false, error: "Invite not found" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "member.invite_revoke",
      targetType: "org_invite",
      targetId: id,
      metadata: { email: revoked.email },
    });

    revalidatePath("/team");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function saveProviderConnectionAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = connectorCreateSchema.parse(input);
    const admin = createAdminSupabaseClient();
    const dek = await loadOrgDek(ctx.orgId);

    const connId = crypto.randomUUID();
    const encrypted = encryptSecret(
      parsed.token,
      dek,
      buildSecretAad(ctx.orgId, "provider_connection", connId),
    );

    const { error } = await admin.from("provider_connections").insert({
      id: connId,
      org_id: ctx.orgId,
      provider: parsed.provider,
      label: parsed.label,
      team_id: parsed.teamId ?? null,
      encrypted_token: encrypted.encryptedValue,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      key_version: encrypted.keyVersion,
      created_by: ctx.userId,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "connector.create",
      targetType: "provider_connection",
      targetId: connId,
      metadata: { provider: parsed.provider, label: parsed.label },
    });

    revalidatePath("/integrations");
    return { ok: true, data: { id: connId } };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteProviderConnectionAction(connectionId: string): Promise<ActionResult> {
  try {
    const id = uuidSchema.parse(connectionId);
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: deleted, error } = await admin
      .from("provider_connections")
      .delete()
      .eq("id", id)
      .eq("org_id", ctx.orgId)
      .select("id, provider, label")
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!deleted) {
      return { ok: false, error: "Connection not found" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "connector.delete",
      targetType: "provider_connection",
      targetId: id,
      metadata: { provider: deleted.provider, label: deleted.label },
    });

    revalidatePath("/integrations");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}
