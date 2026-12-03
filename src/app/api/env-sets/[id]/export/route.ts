import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit";
import { AppHttpError, requireProjectAccess } from "@/lib/auth/rbac";
import { buildSecretAad, decryptSecret } from "@/lib/crypto/secrets";
import { serializeEnvVars } from "@/lib/env-parser";
import { handleRouteError, NO_STORE_HEADERS } from "@/lib/http";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

/** Next.js loads this file in `next dev` and never commits it (it is in the default .gitignore). */
const SAVE_AS = ".env.local";

function buildExportFile(slug: string, environment: string, body: string): string {
  const header = [
    `# ${slug} · ${environment} environment`,
    `# Exported from inventory.dev at ${new Date().toISOString()}. This export was logged.`,
    `# Save as ${SAVE_AS} in the project root. Never commit it; rotate a key here, then re-export.`,
  ];
  return `${header.join("\n")}\n\n${body}\n`;
}

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: envSetId } = await context.params;
    const admin = createAdminSupabaseClient();

    const { data: envSet, error } = await admin
      .from("env_sets")
      .select("id, org_id, project_id, environment, projects!inner(slug)")
      .eq("id", envSetId)
      .maybeSingle();

    if (error || !envSet) {
      throw new AppHttpError(404, "Environment set not found");
    }

    const ctx = await requireProjectAccess(envSet.project_id as string, {
      orgId: envSet.org_id as string,
      requireSecretReveal: true,
    });

    const { data: vars, error: varsError } = await admin
      .from("env_vars")
      .select("id, key, encrypted_value, iv, auth_tag, key_version")
      .eq("env_set_id", envSetId)
      .order("key", { ascending: true });

    if (varsError) {
      throw new Error(`Failed to fetch environment variables: ${varsError.message}`);
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: ctx.projectId,
      action: "env.export",
      targetType: "env_set",
      targetId: envSetId,
      metadata: {
        environment: envSet.environment,
        count: (vars ?? []).length,
      },
    });

    const dek = await loadOrgDek(ctx.orgId);
    const decryptedEntries = (vars ?? []).map((row) => ({
      key: row.key as string,
      value: decryptSecret(
        {
          encryptedValue: row.encrypted_value as string,
          iv: row.iv as string,
          authTag: row.auth_tag as string,
          keyVersion: row.key_version as number,
        },
        dek,
        buildSecretAad(ctx.orgId, "env_var", row.id as string),
      ),
    }));

    const proj = Array.isArray(envSet.projects) ? envSet.projects[0] : envSet.projects;
    const slug = (proj?.slug as string | undefined) ?? "project";
    const environment = envSet.environment as string;
    const envSuffix = environment === "local" ? ".env.local" : `.env.${environment}`;

    return NextResponse.json(
      {
        filename: `${slug}${envSuffix}`,
        saveAs: SAVE_AS,
        count: decryptedEntries.length,
        content: buildExportFile(slug, environment, serializeEnvVars(decryptedEntries)),
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
