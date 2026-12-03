import { z } from "zod";
import { buildMaskedHint } from "@/lib/crypto/secrets";

const SUPABASE_API_BASE = "https://api.supabase.com/v1";

const supabaseProjectApiSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  organization_id: z.string().optional().default(""),
  region: z.string().optional().default("unknown"),
  status: z.string().optional().default("UNKNOWN"),
  created_at: z.string().optional(),
});

const supabaseApiKeySchema = z.object({
  name: z.string(),
  api_key: z.string(),
});

export interface DiscoveredSupabaseProject {
  ref: string;
  name: string;
  organizationId: string;
  region: string;
  status: string;
  apiUrl: string;
  dashboardUrl: string;
  anonKey: string | null;
  serviceRoleKey: string | null;
}

export interface SyncEnvDiffItem {
  key: string;
  environment: "local" | "preview" | "production";
  action: "create" | "update" | "unchanged" | "unreadable_remote";
  maskedHint: string;
  value: string | null;
  isSecret: boolean;
}

/** What a sync preview may send to the browser: never the plaintext value. */
export type RedactedSyncEnvDiffItem = Omit<SyncEnvDiffItem, "value">;

/**
 * Strip plaintext values from a sync plan before it leaves the server.
 * The apply step re-fetches from the provider server-side, so the client
 * only ever needs keys, actions and masked hints.
 */
export function redactSyncPreview<T extends { envDiffs: SyncEnvDiffItem[] }>(
  items: T[],
): Array<Omit<T, "envDiffs"> & { envDiffs: RedactedSyncEnvDiffItem[] }> {
  return items.map((item) => ({
    ...item,
    envDiffs: item.envDiffs.map((diff) => ({
      key: diff.key,
      environment: diff.environment,
      action: diff.action,
      maskedHint: diff.maskedHint,
      isSecret: diff.isSecret,
    })),
  }));
}

export interface SupabaseSyncPreviewItem {
  ref: string;
  name: string;
  region: string;
  status: string;
  apiUrl: string;
  dashboardUrl: string;
  organizationId: string;
  matchedProjectId: string | null;
  matchedProjectName: string | null;
  projectAction: "link_existing" | "create_new";
  envDiffs: SyncEnvDiffItem[];
}

export function slugifyName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70) || "project";
}

export async function fetchSupabaseProjects(
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoveredSupabaseProject[]> {
  const res = await fetchImpl(`${SUPABASE_API_BASE}/projects`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    throw new Error(`Supabase Management API returned ${res.status}`);
  }

  const rawList = await res.json();
  const projects = z.array(supabaseProjectApiSchema).parse(rawList);

  const enriched = await Promise.all(
    projects.map(async (proj) => {
      let anonKey: string | null = null;
      let serviceRoleKey: string | null = null;

      try {
        const keyRes = await fetchImpl(`${SUPABASE_API_BASE}/projects/${proj.id}/api-keys`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(10_000),
        });
        if (keyRes.ok) {
          const parsedKeys = z.array(supabaseApiKeySchema).parse(await keyRes.json());
          anonKey = parsedKeys.find((k) => k.name === "anon")?.api_key ?? null;
          serviceRoleKey = parsedKeys.find((k) => k.name === "service_role")?.api_key ?? null;
        }
      } catch {
        // Non-fatal: metadata still syncs even if key endpoint is restricted.
      }

      return {
        ref: proj.id,
        name: proj.name,
        organizationId: proj.organization_id,
        region: proj.region,
        status: proj.status,
        apiUrl: `https://${proj.id}.supabase.co`,
        dashboardUrl: `https://supabase.com/dashboard/project/${proj.id}`,
        anonKey,
        serviceRoleKey,
      };
    }),
  );

  return enriched;
}

export function computeSupabaseSyncPlan(
  discovered: DiscoveredSupabaseProject[],
  existingProjects: Array<{ id: string; name: string; slug: string }>,
  existingLinks: Array<{ project_id: string; external_resource_id: string | null }>,
  existingEnvHints: Array<{ project_id: string; environment: string; key: string; masked_hint: string }>,
): SupabaseSyncPreviewItem[] {
  return discovered.map((item) => {
    const linked = existingLinks.find((l) => l.external_resource_id === item.ref);
    const slugCandidate = slugifyName(item.name);
    const matched =
      (linked ? existingProjects.find((p) => p.id === linked.project_id) : undefined) ??
      existingProjects.find(
        (p) => p.slug === slugCandidate || p.name.toLowerCase() === item.name.toLowerCase(),
      );

    const candidateVars: Array<{ key: string; value: string | null; isSecret: boolean }> = [
      { key: "NEXT_PUBLIC_SUPABASE_URL", value: item.apiUrl, isSecret: false },
      { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", value: item.anonKey, isSecret: false },
      { key: "SUPABASE_SERVICE_ROLE_KEY", value: item.serviceRoleKey, isSecret: true },
    ];

    const envDiffs: SyncEnvDiffItem[] = candidateVars
      .filter((cv) => cv.value !== null)
      .map((cv) => {
        const val = cv.value as string;
        const hint = buildMaskedHint(val, cv.isSecret);
        const existing = matched
          ? existingEnvHints.find(
              (ev) =>
                ev.project_id === matched.id &&
                ev.environment === "production" &&
                ev.key === cv.key,
            )
          : undefined;

        const action = !existing
          ? "create"
          : existing.masked_hint === hint
            ? "unchanged"
            : "update";

        return {
          key: cv.key,
          environment: "production",
          action,
          maskedHint: hint,
          value: val,
          isSecret: cv.isSecret,
        };
      });

    return {
      ref: item.ref,
      name: item.name,
      region: item.region,
      status: item.status,
      apiUrl: item.apiUrl,
      dashboardUrl: item.dashboardUrl,
      organizationId: item.organizationId,
      matchedProjectId: matched?.id ?? null,
      matchedProjectName: matched?.name ?? null,
      projectAction: matched ? "link_existing" : "create_new",
      envDiffs,
    };
  });
}
