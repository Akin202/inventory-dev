"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { recordAuditEvent } from "@/lib/audit";
import { requireProjectAccess } from "@/lib/auth/rbac";
import { parseEnvText } from "@/lib/env-parser";
import { upsertEncryptedEnvVar } from "@/lib/env-store";
import { loadOrgDek } from "@/lib/org-dek";
import { assertAccountInOrg } from "@/lib/org-scope";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { envBulkImportSchema, envVarDeleteSchema, envVarUpsertSchema } from "@/lib/validations/schemas";

export async function upsertEnvVarAction(input: unknown): Promise<ActionResult> {
  try {
    const parsed = envVarUpsertSchema.parse(input);
    const ctx = await requireProjectAccess(parsed.projectId, { requireSecretReveal: true });
    if (parsed.linkedAccountId) {
      await assertAccountInOrg(ctx.orgId, parsed.linkedAccountId);
    }

    await upsertEncryptedEnvVar({
      orgId: ctx.orgId,
      projectId: parsed.projectId,
      environment: parsed.environment,
      key: parsed.key,
      value: parsed.value,
      isSecret: parsed.isSecret,
      source: "manual",
      actorUserId: ctx.userId,
      linkedAccountId: parsed.linkedAccountId ?? null,
    });

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "secret.update",
      targetType: "env_var",
      targetId: `${parsed.environment}:${parsed.key}`,
      metadata: { environment: parsed.environment, key: parsed.key },
    });

    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function bulkImportEnvAction(
  input: unknown,
): Promise<ActionResult<{ created: number; updated: number; skipped: number; warnings: string[] }>> {
  try {
    const parsed = envBulkImportSchema.parse(input);
    const ctx = await requireProjectAccess(parsed.projectId, { requireSecretReveal: true });
    const parsedEnv = parseEnvText(parsed.rawEnvText);

    if (parsedEnv.errors.length > 0) {
      return { ok: false, error: parsedEnv.errors[0] ?? "Failed to parse .env block" };
    }
    if (parsedEnv.entries.length === 0) {
      return { ok: false, error: "No valid environment variables found" };
    }

    const dek = await loadOrgDek(ctx.orgId);
    const admin = createAdminSupabaseClient();

    // Auto-match linked accounts by provider when unique in project
    const { data: projectLinks } = await admin
      .from("project_accounts")
      .select("account_id, accounts!inner(provider)")
      .eq("project_id", parsed.projectId);

    const providerAccountMap = new Map<string, string>();
    for (const row of projectLinks ?? []) {
      const acc = Array.isArray(row.accounts) ? row.accounts[0] : row.accounts;
      if (acc?.provider && !providerAccountMap.has(acc.provider as string)) {
        providerAccountMap.set(acc.provider as string, row.account_id as string);
      }
    }

    const counts = { created: 0, updated: 0, skipped: 0 };
    let failure: { key: string; message: string } | null = null;

    for (const entry of parsedEnv.entries) {
      const linkedAccountId = entry.suggestedProvider
        ? (providerAccountMap.get(entry.suggestedProvider) ?? null)
        : null;
      try {
        const outcome = await upsertEncryptedEnvVar(
          {
            orgId: ctx.orgId,
            projectId: parsed.projectId,
            environment: parsed.environment,
            key: entry.key,
            value: entry.value,
            isSecret: entry.isLikelySecret,
            source: "env_import",
            actorUserId: ctx.userId,
            linkedAccountId,
            overwriteExisting: parsed.overwriteExisting,
          },
          dek,
        );
        counts[outcome] += 1;
      } catch (err) {
        failure = { key: entry.key, message: err instanceof Error ? err.message : "write failed" };
        break;
      }
    }

    // Audit what was actually written, even when the import stopped part-way.
    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "env.import",
      targetType: "env_set",
      targetId: parsed.environment,
      metadata: failure ? { ...counts, failedKey: failure.key } : counts,
    });

    if (failure) {
      revalidatePath("/");
      return {
        ok: false,
        error: `Stopped at ${failure.key} after saving ${counts.created + counts.updated} keys: ${failure.message}`,
      };
    }

    revalidatePath("/");
    return {
      ok: true,
      data: { ...counts, warnings: parsedEnv.warnings },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteEnvVarAction(
  projectId: string,
  envVarId: string,
): Promise<ActionResult> {
  try {
    envVarDeleteSchema.parse({ projectId, envVarId });
    const ctx = await requireProjectAccess(projectId, { requireSecretReveal: true });
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from("env_vars")
      .select("id, key, env_sets!inner(project_id, environment)")
      .eq("id", envVarId)
      .eq("org_id", ctx.orgId)
      .maybeSingle();

    const envSet = Array.isArray(existing?.env_sets)
      ? existing?.env_sets[0]
      : existing?.env_sets;

    if (!existing || envSet?.project_id !== projectId) {
      return { ok: false, error: "Environment variable not found" };
    }

    const { error } = await admin.from("env_vars").delete().eq("id", envVarId).eq("org_id", ctx.orgId);
    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId,
      action: "secret.delete",
      targetType: "env_var",
      targetId: envVarId,
      metadata: { key: existing.key, environment: envSet?.environment },
    });

    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}
