"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { recordAuditEvent } from "@/lib/audit";
import { requireOrgAdmin } from "@/lib/auth/rbac";
import { buildSecretAad, encryptSecret } from "@/lib/crypto/secrets";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { assertAccountInOrg } from "@/lib/org-scope";
import { accountSchema, accountUpdateSchema, uuidSchema } from "@/lib/validations/schemas";
import { z } from "zod";

export async function createAccountAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = accountSchema.parse(input);
    const admin = createAdminSupabaseClient();
    const accountId = crypto.randomUUID();

    let encryptedCreds: string | null = null;
    let credIv: string | null = null;
    let credTag: string | null = null;

    if (parsed.credentialsSecret && parsed.credentialsSecret.trim() !== "") {
      const dek = await loadOrgDek(ctx.orgId);
      const encrypted = encryptSecret(
        parsed.credentialsSecret,
        dek,
        buildSecretAad(ctx.orgId, "account_credentials", accountId),
      );
      encryptedCreds = encrypted.encryptedValue;
      credIv = encrypted.iv;
      credTag = encrypted.authTag;
    }

    const { error } = await admin.from("accounts").insert({
      id: accountId,
      org_id: ctx.orgId,
      provider: parsed.provider,
      label: parsed.label,
      account_identifier: parsed.accountIdentifier,
      external_id: parsed.externalId ?? null,
      dashboard_url: parsed.dashboardUrl ?? null,
      owner_user_id: parsed.ownerUserId ?? ctx.userId,
      encrypted_credentials: encryptedCreds,
      cred_iv: credIv,
      cred_tag: credTag,
      key_version: 1,
      notes: parsed.notes ?? null,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "account.create",
      targetType: "account",
      targetId: accountId,
      metadata: { provider: parsed.provider, label: parsed.label },
    });

    revalidatePath("/accounts");
    return { ok: true, data: { id: accountId } };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateAccountAction(
  accountId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const id = z.string().uuid().parse(accountId);
    const parsed = accountUpdateSchema.parse(input);
    await assertAccountInOrg(ctx.orgId, id);
    const admin = createAdminSupabaseClient();

    const update: Record<string, unknown> = {
      provider: parsed.provider,
      label: parsed.label,
      account_identifier: parsed.accountIdentifier,
      external_id: parsed.externalId ?? null,
      dashboard_url: parsed.dashboardUrl ?? null,
      notes: parsed.notes ?? null,
    };
    if (parsed.ownerUserId !== undefined) {
      update.owner_user_id = parsed.ownerUserId;
    }

    if (parsed.credentialsMode === "replace") {
      const dek = await loadOrgDek(ctx.orgId);
      const encrypted = encryptSecret(
        (parsed.credentialsSecret ?? "").trim(),
        dek,
        buildSecretAad(ctx.orgId, "account_credentials", id),
      );
      update.encrypted_credentials = encrypted.encryptedValue;
      update.cred_iv = encrypted.iv;
      update.cred_tag = encrypted.authTag;
      update.key_version = encrypted.keyVersion;
    } else if (parsed.credentialsMode === "clear") {
      update.encrypted_credentials = null;
      update.cred_iv = null;
      update.cred_tag = null;
    }

    const { error } = await admin
      .from("accounts")
      .update(update)
      .eq("id", id)
      .eq("org_id", ctx.orgId);

    if (error) {
      return { ok: false, error: error.message };
    }

    const credentialsAudit = { keep: "unchanged", replace: "replaced", clear: "cleared" } as const;
    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "account.update",
      targetType: "account",
      targetId: id,
      metadata: { label: parsed.label, credentials: credentialsAudit[parsed.credentialsMode] },
    });

    revalidatePath("/accounts");
    revalidatePath("/");
    revalidatePath("/projects/[slug]", "page");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteAccountAction(accountId: string): Promise<ActionResult> {
  try {
    uuidSchema.parse(accountId);
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: deleted, error } = await admin
      .from("accounts")
      .delete()
      .eq("id", accountId)
      .eq("org_id", ctx.orgId)
      .select("id, label")
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!deleted) {
      return { ok: false, error: "Account not found" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "account.delete",
      targetType: "account",
      targetId: accountId,
      metadata: { label: deleted.label },
    });

    revalidatePath("/accounts");
    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}
