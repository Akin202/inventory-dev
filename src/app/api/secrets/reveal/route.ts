import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { AppHttpError, requireAccountRevealAccess, requireProjectAccess } from "@/lib/auth/rbac";
import { buildSecretAad, decryptSecret } from "@/lib/crypto/secrets";
import { handleRouteError, NO_STORE_HEADERS } from "@/lib/http";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { revealSecretRequestSchema } from "@/lib/validations/schemas";

export async function POST(request: NextRequest) {
  try {
    const parsed = revealSecretRequestSchema.parse(await request.json());
    const admin = createAdminSupabaseClient();

    if (parsed.targetType === "env_var") {
      const { data: envVar, error } = await admin
        .from("env_vars")
        .select(
          "id, org_id, env_set_id, key, encrypted_value, iv, auth_tag, key_version, env_sets!inner(project_id, environment)",
        )
        .eq("id", parsed.id)
        .maybeSingle();

      if (error || !envVar) {
        throw new AppHttpError(404, "Environment variable not found");
      }

      const envSet = Array.isArray(envVar.env_sets) ? envVar.env_sets[0] : envVar.env_sets;
      if (!envSet) {
        throw new AppHttpError(404, "Environment set not found");
      }

      const ctx = await requireProjectAccess(envSet.project_id as string, {
        orgId: envVar.org_id as string,
        requireSecretReveal: true,
      });

      await recordAuditEvent({
        orgId: ctx.orgId,
        actorUserId: ctx.userId,
        projectId: ctx.projectId,
        action: "secret.reveal",
        targetType: "env_var",
        targetId: envVar.id as string,
        metadata: {
          key: envVar.key,
          environment: envSet.environment,
        },
      });

      const dek = await loadOrgDek(ctx.orgId);
      const value = decryptSecret(
        {
          encryptedValue: envVar.encrypted_value as string,
          iv: envVar.iv as string,
          authTag: envVar.auth_tag as string,
          keyVersion: envVar.key_version as number,
        },
        dek,
        buildSecretAad(ctx.orgId, "env_var", envVar.id as string),
      );

      return NextResponse.json(
        { id: envVar.id, key: envVar.key, value },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    const { data: account, error: accError } = await admin
      .from("accounts")
      .select("id, org_id, label, encrypted_credentials, cred_iv, cred_tag, key_version")
      .eq("id", parsed.id)
      .maybeSingle();

    if (accError || !account) {
      throw new AppHttpError(404, "Account not found");
    }

    // Admins, or developers assigned (with reveal on) to a project using this account.
    const ctx = await requireAccountRevealAccess(account.id as string, account.org_id as string);

    if (!account.encrypted_credentials || !account.cred_iv || !account.cred_tag) {
      throw new AppHttpError(404, "No stored credentials on this account");
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "account.reveal_creds",
      targetType: "account",
      targetId: account.id as string,
      metadata: { label: account.label, role: ctx.role },
    });

    const dek = await loadOrgDek(ctx.orgId);
    const value = decryptSecret(
      {
        encryptedValue: account.encrypted_credentials as string,
        iv: account.cred_iv as string,
        authTag: account.cred_tag as string,
        keyVersion: account.key_version as number,
      },
      dek,
      buildSecretAad(ctx.orgId, "account_credentials", account.id as string),
    );

    return NextResponse.json(
      { id: account.id, label: account.label, value },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
