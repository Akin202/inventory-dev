import "server-only";
import { recordAuditEvent } from "@/lib/audit";
import type { SyncEnvDiffItem } from "@/lib/connectors/supabase";
import { upsertEncryptedEnvVar } from "@/lib/env-store";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { SyncProvider, VarSource } from "@/types/database";

/** One provider project, normalized so Supabase and Vercel share one apply path. */
export interface SyncApplyItem {
  name: string;
  matchedProjectId: string | null;
  /** Used only when no inventory project matches. */
  newProjectSlug: string;
  newProjectFields?: { repo_url?: string | null; prod_url?: string | null };
  link: {
    roleLabel: string;
    externalResourceId: string;
    externalResourceUrl: string | null;
    notes: string | null;
  };
  envDiffs: SyncEnvDiffItem[];
}

export interface SyncApplyContext {
  orgId: string;
  actorUserId: string;
  connectionId: string;
  provider: SyncProvider;
  accountId: string;
  dek: Buffer;
  source: VarSource;
}

export interface SyncApplyResult {
  projectsLinked: number;
  varsApplied: number;
  /** Set when the run stopped part-way; the counts say what was saved. */
  error?: string;
}

type AdminClient = ReturnType<typeof createAdminSupabaseClient>;

function shouldWrite(diff: SyncEnvDiffItem): diff is SyncEnvDiffItem & { value: string } {
  return diff.value !== null && diff.action !== "unchanged" && diff.action !== "unreadable_remote";
}

async function createProject(admin: AdminClient, ctx: SyncApplyContext, item: SyncApplyItem): Promise<string> {
  const { data, error } = await admin
    .from("projects")
    .insert({
      org_id: ctx.orgId,
      name: item.name,
      slug: item.newProjectSlug,
      status: "active",
      created_by: ctx.actorUserId,
      ...item.newProjectFields,
    })
    .select("id")
    .single();
  if (error || !data) {
    throw new Error(`Failed to create project ${item.name}: ${error?.message ?? "unknown"}`);
  }
  return data.id as string;
}

async function linkProject(admin: AdminClient, ctx: SyncApplyContext, item: SyncApplyItem, projectId: string) {
  const { error } = await admin.from("project_accounts").upsert(
    {
      org_id: ctx.orgId,
      project_id: projectId,
      account_id: ctx.accountId,
      role_label: item.link.roleLabel,
      external_resource_id: item.link.externalResourceId,
      external_resource_url: item.link.externalResourceUrl,
      notes: item.link.notes,
    },
    { onConflict: "project_id,account_id,role_label" },
  );
  if (error) {
    throw new Error(`Failed to link ${item.name}: ${error.message}`);
  }
}

export async function applySyncItems(items: SyncApplyItem[], ctx: SyncApplyContext): Promise<SyncApplyResult> {
  const admin = createAdminSupabaseClient();
  const counts = { projectsLinked: 0, varsApplied: 0 };
  let failure: string | null = null;

  try {
    for (const item of items) {
      const projectId = item.matchedProjectId ?? (await createProject(admin, ctx, item));
      await linkProject(admin, ctx, item, projectId);
      counts.projectsLinked += 1;

      for (const diff of item.envDiffs.filter(shouldWrite)) {
        await upsertEncryptedEnvVar(
          {
            orgId: ctx.orgId,
            projectId,
            environment: diff.environment,
            key: diff.key,
            value: diff.value,
            isSecret: diff.isSecret,
            source: ctx.source,
            actorUserId: ctx.actorUserId,
            linkedAccountId: ctx.accountId,
          },
          ctx.dek,
        );
        counts.varsApplied += 1;
      }
    }
  } catch (err) {
    failure = err instanceof Error ? err.message : "Sync failed";
  }

  const summary = `${counts.projectsLinked} projects, ${counts.varsApplied} env vars`;
  await admin
    .from("provider_connections")
    .update({
      last_synced_at: new Date().toISOString(),
      last_sync_status: failure ? `Failed after ${summary}` : `Synced ${summary}`,
    })
    .eq("id", ctx.connectionId)
    .eq("org_id", ctx.orgId);

  // Audit what was actually written, even when the run stopped part-way.
  await recordAuditEvent({
    orgId: ctx.orgId,
    actorUserId: ctx.actorUserId,
    action: "sync.run",
    targetType: "provider_connection",
    targetId: ctx.connectionId,
    metadata: failure
      ? { provider: ctx.provider, ...counts, failed: true, error: failure }
      : { provider: ctx.provider, ...counts },
  });

  return failure ? { ...counts, error: failure } : counts;
}
