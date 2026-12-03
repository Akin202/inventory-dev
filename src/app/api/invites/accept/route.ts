import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit";
import { AppHttpError, requireSessionUser } from "@/lib/auth/rbac";
import { hashInviteToken } from "@/lib/crypto/secrets";
import { handleRouteError, NO_STORE_HEADERS } from "@/lib/http";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { OrgRole } from "@/types/database";

type AdminClient = ReturnType<typeof createAdminSupabaseClient>;

/**
 * Give the invitee the invited role without ever lowering a role they already
 * hold: an admin who accepts a developer invite stays admin.
 */
async function applyInviteRole(
  admin: AdminClient,
  orgId: string,
  userId: string,
  invitedRole: OrgRole,
): Promise<void> {
  const { data: existing, error: readError } = await admin
    .from("org_memberships")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();

  if (readError) {
    throw new Error(`Failed to read membership: ${readError.message}`);
  }

  if (!existing) {
    const { error } = await admin
      .from("org_memberships")
      .insert({ org_id: orgId, user_id: userId, role: invitedRole });
    if (error) {
      throw new Error(`Failed to activate membership: ${error.message}`);
    }
    return;
  }

  if (existing.role === "admin" || existing.role === invitedRole) {
    return;
  }

  const { error } = await admin
    .from("org_memberships")
    .update({ role: invitedRole })
    .eq("org_id", orgId)
    .eq("user_id", userId);
  if (error) {
    throw new Error(`Failed to update membership role: ${error.message}`);
  }
}

const acceptSchema = z.object({
  token: z.string().min(10),
});

export async function POST(request: NextRequest) {
  try {
    const session = await requireSessionUser();
    const { token } = acceptSchema.parse(await request.json());
    const tokenHash = hashInviteToken(token);
    const admin = createAdminSupabaseClient();

    const { data: invite, error } = await admin
      .from("org_invites")
      .select("id, org_id, email, role, expires_at, accepted_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error || !invite) {
      throw new AppHttpError(404, "Invite link is invalid");
    }
    if (invite.accepted_at) {
      throw new AppHttpError(409, "Invite has already been used");
    }
    if (new Date(invite.expires_at as string).getTime() < Date.now()) {
      throw new AppHttpError(410, "Invite link has expired");
    }
    if ((invite.email as string).toLowerCase() !== session.email.toLowerCase()) {
      throw new AppHttpError(403, "Sign in with the invited email address to accept");
    }

    // Claim the invite atomically: only one request can flip accepted_at from null.
    const { data: claimed, error: claimError } = await admin
      .from("org_invites")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", invite.id)
      .is("accepted_at", null)
      .select("id")
      .maybeSingle();

    if (claimError) {
      throw new Error(`Failed to claim invite: ${claimError.message}`);
    }
    if (!claimed) {
      throw new AppHttpError(409, "Invite has already been used");
    }

    try {
      await applyInviteRole(admin, invite.org_id as string, session.userId, invite.role as OrgRole);
    } catch (err) {
      // Release the claim so the invitee can retry.
      await admin.from("org_invites").update({ accepted_at: null }).eq("id", invite.id);
      throw err;
    }

    await recordAuditEvent({
      orgId: invite.org_id as string,
      actorUserId: session.userId,
      action: "member.invite_accept",
      targetType: "org_invite",
      targetId: invite.id as string,
      metadata: { role: invite.role },
    });

    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    return handleRouteError(err);
  }
}
