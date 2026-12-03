import "server-only";
import { buildMaskedHint, buildSecretAad, encryptSecret } from "@/lib/crypto/secrets";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { EnvName, VarSource } from "@/types/database";

export async function ensureEnvSet(
  orgId: string,
  projectId: string,
  environment: EnvName,
): Promise<string> {
  const admin = createAdminSupabaseClient();
  const { data: existing } = await admin
    .from("env_sets")
    .select("id")
    .eq("project_id", projectId)
    .eq("environment", environment)
    .maybeSingle();

  if (existing?.id) {
    return existing.id as string;
  }

  const { data: created, error } = await admin
    .from("env_sets")
    .insert({
      org_id: orgId,
      project_id: projectId,
      environment,
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(`Failed to create ${environment} env set: ${error?.message ?? "unknown"}`);
  }
  return created.id as string;
}

export interface UpsertEncryptedVarInput {
  orgId: string;
  projectId: string;
  environment: EnvName;
  key: string;
  value: string;
  isSecret: boolean;
  source: VarSource;
  actorUserId: string;
  linkedAccountId?: string | null;
  overwriteExisting?: boolean;
}

export async function upsertEncryptedEnvVar(
  input: UpsertEncryptedVarInput,
  dekBuffer?: Buffer,
): Promise<"created" | "updated" | "skipped"> {
  const admin = createAdminSupabaseClient();
  const envSetId = await ensureEnvSet(input.orgId, input.projectId, input.environment);

  const { data: existing } = await admin
    .from("env_vars")
    .select("id")
    .eq("env_set_id", envSetId)
    .eq("key", input.key)
    .maybeSingle();

  if (existing && input.overwriteExisting === false) {
    return "skipped";
  }

  const recordId = (existing?.id as string | undefined) ?? crypto.randomUUID();
  const dek = dekBuffer ?? (await loadOrgDek(input.orgId));
  const encrypted = encryptSecret(
    input.value,
    dek,
    buildSecretAad(input.orgId, "env_var", recordId),
  );
  const maskedHint = buildMaskedHint(input.value, input.isSecret);

  if (existing) {
    const { error } = await admin
      .from("env_vars")
      .update({
        encrypted_value: encrypted.encryptedValue,
        iv: encrypted.iv,
        auth_tag: encrypted.authTag,
        key_version: encrypted.keyVersion,
        masked_hint: maskedHint,
        is_secret: input.isSecret,
        source: input.source,
        linked_account_id: input.linkedAccountId ?? null,
        updated_by: input.actorUserId,
      })
      .eq("id", recordId);

    if (error) {
      throw new Error(`Failed to update ${input.key}: ${error.message}`);
    }
    return "updated";
  }

  const { error } = await admin.from("env_vars").insert({
    id: recordId,
    org_id: input.orgId,
    env_set_id: envSetId,
    key: input.key,
    encrypted_value: encrypted.encryptedValue,
    iv: encrypted.iv,
    auth_tag: encrypted.authTag,
    key_version: encrypted.keyVersion,
    masked_hint: maskedHint,
    linked_account_id: input.linkedAccountId ?? null,
    is_secret: input.isSecret,
    source: input.source,
    updated_by: input.actorUserId,
  });

  if (error) {
    throw new Error(`Failed to insert ${input.key}: ${error.message}`);
  }
  return "created";
}
