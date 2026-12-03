import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppHttpError, requireOrgAdmin } from "@/lib/auth/rbac";
import { applySyncItems, type SyncApplyResult } from "@/lib/connectors/apply-sync";
import {
  computeSupabaseSyncPlan,
  fetchSupabaseProjects,
  redactSyncPreview,
  slugifyName,
} from "@/lib/connectors/supabase";
import { computeVercelSyncPlan, fetchVercelProjects } from "@/lib/connectors/vercel";
import { buildSecretAad, decryptSecret } from "@/lib/crypto/secrets";
import { handleRouteError, NO_STORE_HEADERS } from "@/lib/http";
import { loadOrgDek } from "@/lib/org-dek";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { SyncProvider } from "@/types/database";

const syncRequestSchema = z.object({
  connectionId: z.string().uuid(),
  mode: z.enum(["preview", "apply"]).default("preview"),
  selectedRefs: z.array(z.string().min(1)).optional(),
});

async function loadSyncContext(orgId: string, connectionId: string, provider: SyncProvider) {
  const admin = createAdminSupabaseClient();
  const { data: conn, error } = await admin
    .from("provider_connections")
    .select("id, org_id, provider, label, team_id, encrypted_token, iv, auth_tag, key_version")
    .eq("id", connectionId)
    .eq("org_id", orgId)
    .eq("provider", provider)
    .maybeSingle();

  if (error || !conn) {
    throw new AppHttpError(404, "Provider connection not found");
  }

  const dek = await loadOrgDek(orgId);
  const token = decryptSecret(
    {
      encryptedValue: conn.encrypted_token as string,
      iv: conn.iv as string,
      authTag: conn.auth_tag as string,
      keyVersion: conn.key_version as number,
    },
    dek,
    buildSecretAad(orgId, "provider_connection", conn.id as string),
  );

  const [{ data: projects }, { data: links }, { data: envVarRows }] = await Promise.all([
    admin.from("projects").select("id, name, slug").eq("org_id", orgId),
    admin.from("project_accounts").select("project_id, external_resource_id").eq("org_id", orgId),
    admin
      .from("env_vars")
      .select("key, masked_hint, env_sets!inner(project_id, environment)")
      .eq("org_id", orgId),
  ]);

  const existingEnvHints = (envVarRows ?? []).map((row) => {
    const es = Array.isArray(row.env_sets) ? row.env_sets[0] : row.env_sets;
    return {
      project_id: (es?.project_id as string) ?? "",
      environment: (es?.environment as string) ?? "production",
      key: row.key as string,
      masked_hint: row.masked_hint as string,
    };
  });

  return {
    conn,
    dek,
    token,
    existingProjects: (projects ?? []) as Array<{ id: string; name: string; slug: string }>,
    existingLinks: (links ?? []) as Array<{ project_id: string; external_resource_id: string | null }>,
    existingEnvHints,
  };
}

async function ensureProviderAccount(
  orgId: string,
  provider: SyncProvider,
  label: string,
  identifier: string,
  externalId: string | null,
  dashboardUrl: string,
  actorUserId: string,
): Promise<string> {
  const admin = createAdminSupabaseClient();
  const { data: existing } = await admin
    .from("accounts")
    .select("id")
    .eq("org_id", orgId)
    .eq("provider", provider)
    .eq("account_identifier", identifier)
    .maybeSingle();

  if (existing?.id) {
    return existing.id as string;
  }

  const { data: created, error } = await admin
    .from("accounts")
    .insert({
      org_id: orgId,
      provider,
      label,
      account_identifier: identifier,
      external_id: externalId,
      dashboard_url: dashboardUrl,
      owner_user_id: actorUserId,
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(`Failed to create ${provider} account record: ${error?.message ?? "unknown"}`);
  }
  return created.id as string;
}

function applyResponse(provider: SyncProvider, result: SyncApplyResult): NextResponse {
  const { projectsLinked, varsApplied } = result;
  if (result.error) {
    return NextResponse.json(
      {
        error: `Sync stopped part-way. ${projectsLinked} projects and ${varsApplied} env vars were saved; details are in the audit log.`,
        projectsLinked,
        varsApplied,
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { ok: true, provider, projectsLinked, varsApplied },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = z.enum(["supabase", "vercel"]).parse(rawProvider);
    const body = syncRequestSchema.parse(await request.json());
    const ctx = await requireOrgAdmin();

    const syncCtx = await loadSyncContext(ctx.orgId, body.connectionId, provider);
    const applyCtx = {
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      connectionId: body.connectionId,
      provider,
      dek: syncCtx.dek,
    };

    if (provider === "supabase") {
      const discovered = await fetchSupabaseProjects(syncCtx.token);
      const preview = computeSupabaseSyncPlan(
        discovered,
        syncCtx.existingProjects,
        syncCtx.existingLinks,
        syncCtx.existingEnvHints,
      );

      if (body.mode === "preview") {
        return NextResponse.json(
          { provider, preview: redactSyncPreview(preview) },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      }

      const selectedSet = body.selectedRefs ? new Set(body.selectedRefs) : null;
      const toApply = selectedSet ? preview.filter((item) => selectedSet.has(item.ref)) : preview;

      const accountId = await ensureProviderAccount(
        ctx.orgId,
        "supabase",
        syncCtx.conn.label as string,
        `supabase:${syncCtx.conn.id as string}`,
        null,
        "https://supabase.com/dashboard/projects",
        ctx.userId,
      );

      const result = await applySyncItems(
        toApply.map((item) => ({
          name: item.name,
          matchedProjectId: item.matchedProjectId,
          newProjectSlug: `${slugifyName(item.name)}-${item.ref.slice(0, 4)}`,
          link: {
            roleLabel: "primary_db",
            externalResourceId: item.ref,
            externalResourceUrl: item.dashboardUrl,
            notes: `Region: ${item.region}`,
          },
          envDiffs: item.envDiffs,
        })),
        { ...applyCtx, accountId, source: "supabase_sync" },
      );
      return applyResponse(provider, result);
    }

    const discoveredVercel = await fetchVercelProjects(
      syncCtx.token,
      (syncCtx.conn.team_id as string | null) ?? null,
    );
    const preview = computeVercelSyncPlan(
      discoveredVercel,
      syncCtx.existingProjects,
      syncCtx.existingLinks,
      syncCtx.existingEnvHints,
    );

    if (body.mode === "preview") {
      return NextResponse.json(
          { provider, preview: redactSyncPreview(preview) },
          { status: 200, headers: NO_STORE_HEADERS },
        );
    }

    const selectedSet = body.selectedRefs ? new Set(body.selectedRefs) : null;
    const toApply = selectedSet
      ? preview.filter((item) => selectedSet.has(item.vercelProjectId))
      : preview;

    const accountId = await ensureProviderAccount(
      ctx.orgId,
      "vercel",
      syncCtx.conn.label as string,
      (syncCtx.conn.team_id as string | null) ?? `vercel:${syncCtx.conn.id as string}`,
      (syncCtx.conn.team_id as string | null) ?? null,
      "https://vercel.com/dashboard",
      ctx.userId,
    );

    const result = await applySyncItems(
      toApply.map((item) => ({
        name: item.name,
        matchedProjectId: item.matchedProjectId,
        newProjectSlug: `${slugifyName(item.name)}-${item.vercelProjectId.slice(-4).toLowerCase()}`,
        newProjectFields: { repo_url: item.repoUrl, prod_url: item.prodUrl },
        link: {
          roleLabel: "hosting",
          externalResourceId: item.vercelProjectId,
          externalResourceUrl: item.dashboardUrl,
          notes: item.framework ? `Framework: ${item.framework}` : null,
        },
        envDiffs: item.envDiffs,
      })),
      { ...applyCtx, accountId, source: "vercel_sync" },
    );
    return applyResponse(provider, result);
  } catch (err) {
    return handleRouteError(err);
  }
}
