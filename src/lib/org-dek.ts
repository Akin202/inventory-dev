import "server-only";
import { unwrapOrgDek } from "@/lib/crypto/secrets";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function loadOrgDek(orgId: string): Promise<Buffer> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("organizations")
    .select("encrypted_dek, dek_iv, dek_tag, key_version")
    .eq("id", orgId)
    .single();

  if (error || !data) {
    throw new Error("Organization encryption key not found");
  }

  return unwrapOrgDek(
    {
      encryptedDek: data.encrypted_dek as string,
      iv: data.dek_iv as string,
      authTag: data.dek_tag as string,
      keyVersion: data.key_version as number,
    },
    orgId,
  );
}
