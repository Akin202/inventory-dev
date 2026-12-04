import { z } from "zod";
import { buildMaskedHint } from "@/lib/crypto/secrets";
import { isLikelySecretKey } from "@/lib/env-parser";
import { slugifyName, type SyncEnvDiffItem } from "@/lib/connectors/supabase";
import type { EnvName } from "@/types/database";

const VERCEL_API_BASE = "https://api.vercel.com";

const vercelProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  framework: z.string().nullable().optional(),
  link: z
    .object({
      type: z.string().optional(),
      org: z.string().optional(),
      repo: z.string().optional(),
    })
    .optional(),
  targets: z
    .object({
      production: z
        .object({
          alias: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
});

const vercelEnvSchema = z.object({
  id: z.string().optional(),
  key: z.string().min(1),
  value: z.string().optional(),
  type: z.string().optional(),
  decrypted: z.boolean().optional(),
  target: z.union([z.array(z.string()), z.string()]).optional(),
});

type VercelEnvRow = z.infer<typeof vercelEnvSchema>;

/** Why a remote value was not imported. Unreadable values are never stored. */
export type VercelUnreadableReason = "sensitive" | "encrypted" | "empty";

export interface DiscoveredVercelEnv {
  key: string;
  value: string | null;
  targets: EnvName[];
  isSecret: boolean;
  unreadableReason: VercelUnreadableReason | null;
}

const UNREADABLE_HINTS: Record<VercelUnreadableReason, string> = {
  sensitive: "Sensitive on Vercel (never readable): add it manually",
  encrypted: "Vercel kept it encrypted: add it manually",
  empty: "Empty on Vercel: nothing to import",
};

export interface DiscoveredVercelProject {
  id: string;
  name: string;
  framework: string | null;
  repoUrl: string | null;
  prodUrl: string | null;
  dashboardUrl: string;
  envs: DiscoveredVercelEnv[];
}

export interface VercelSyncPreviewItem {
  vercelProjectId: string;
  name: string;
  framework: string | null;
  repoUrl: string | null;
  prodUrl: string | null;
  dashboardUrl: string;
  matchedProjectId: string | null;
  matchedProjectName: string | null;
  projectAction: "link_existing" | "create_new";
  envDiffs: SyncEnvDiffItem[];
}

export function mapVercelTargets(target: string[] | string | undefined): EnvName[] {
  const rawList = Array.isArray(target) ? target : target ? [target] : ["production"];
  const mapped = new Set<EnvName>();
  for (const t of rawList) {
    if (t === "development") mapped.add("local");
    else if (t === "preview") mapped.add("preview");
    else if (t === "production") mapped.add("production");
  }
  return mapped.size > 0 ? Array.from(mapped) : ["production"];
}

function teamQuery(teamId: string | null | undefined, extra = ""): string {
  const params = new URLSearchParams(extra);
  if (teamId) params.set("teamId", teamId);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

async function vercelGet(url: string, token: string, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * The list endpoint can hand back Vercel's own ciphertext with
 * `decrypted: false`. Ask for that one variable again; if it is still not
 * decrypted, report it as unreadable rather than store the ciphertext.
 */
async function fetchDecryptedValue(
  projectId: string,
  envId: string,
  token: string,
  teamId: string | null | undefined,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const url = `${VERCEL_API_BASE}/v1/projects/${encodeURIComponent(projectId)}/env/${encodeURIComponent(envId)}${teamQuery(teamId)}`;
  try {
    const res = await vercelGet(url, token, fetchImpl);
    if (!res.ok) return null;
    const row = vercelEnvSchema.partial({ key: true }).parse(await res.json());
    return row.decrypted === true && row.value ? row.value : null;
  } catch {
    return null;
  }
}

/** Decide what (if anything) to import for one listed variable. */
async function resolveEnvValue(
  row: VercelEnvRow,
  projectId: string,
  token: string,
  teamId: string | null | undefined,
  fetchImpl: typeof fetch,
): Promise<{ value: string | null; unreadableReason: VercelUnreadableReason | null }> {
  if (row.type === "sensitive" || row.type === "secret") {
    return { value: null, unreadableReason: "sensitive" };
  }
  if (row.type === "plain") {
    return row.value ? { value: row.value, unreadableReason: null } : { value: null, unreadableReason: "empty" };
  }
  // "encrypted" (or untyped): trust the value only when Vercel says it is decrypted.
  if (row.decrypted === true) {
    return row.value ? { value: row.value, unreadableReason: null } : { value: null, unreadableReason: "empty" };
  }
  const value = row.id ? await fetchDecryptedValue(projectId, row.id, token, teamId, fetchImpl) : null;
  return value ? { value, unreadableReason: null } : { value: null, unreadableReason: "encrypted" };
}

async function fetchVercelProjectEnvs(
  projectId: string,
  token: string,
  teamId: string | null | undefined,
  fetchImpl: typeof fetch,
): Promise<DiscoveredVercelEnv[]> {
  const url = `${VERCEL_API_BASE}/v10/projects/${encodeURIComponent(projectId)}/env${teamQuery(teamId, "decrypt=true")}`;
  const res = await vercelGet(url, token, fetchImpl);
  if (!res.ok) return [];

  const { envs } = z.object({ envs: z.array(vercelEnvSchema) }).parse(await res.json());
  // System variables (VERCEL_URL etc.) are Vercel's, not the project's.
  const userEnvs = envs.filter((row) => row.type !== "system");

  return Promise.all(
    userEnvs.map(async (row) => {
      const { value, unreadableReason } = await resolveEnvValue(row, projectId, token, teamId, fetchImpl);
      return {
        key: row.key,
        value,
        targets: mapVercelTargets(row.target),
        isSecret:
          row.type === "encrypted" || row.type === "secret" || row.type === "sensitive" || isLikelySecretKey(row.key),
        unreadableReason,
      };
    }),
  );
}

export async function fetchVercelProjects(
  token: string,
  teamId?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<DiscoveredVercelProject[]> {
  const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}&limit=50` : "?limit=50";
  const res = await fetchImpl(`${VERCEL_API_BASE}/v9/projects${qs}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    throw new Error(`Vercel API returned ${res.status}`);
  }

  const body = z
    .object({ projects: z.array(vercelProjectSchema) })
    .parse(await res.json());

  return Promise.all(
    body.projects.map(async (proj) => {
      const repoUrl =
        proj.link?.type === "github" && proj.link.org && proj.link.repo
          ? `https://github.com/${proj.link.org}/${proj.link.repo}`
          : null;
      const firstAlias = proj.targets?.production?.alias?.[0];
      const prodUrl = firstAlias ? `https://${firstAlias}` : null;

      let envs: DiscoveredVercelEnv[] = [];
      try {
        envs = await fetchVercelProjectEnvs(proj.id, token, teamId, fetchImpl);
      } catch {
        // Non-fatal: project metadata still imports.
      }

      return {
        id: proj.id,
        name: proj.name,
        framework: proj.framework ?? null,
        repoUrl,
        prodUrl,
        dashboardUrl: `https://vercel.com/dashboard?project=${encodeURIComponent(proj.name)}`,
        envs,
      };
    }),
  );
}

export function computeVercelSyncPlan(
  discovered: DiscoveredVercelProject[],
  existingProjects: Array<{ id: string; name: string; slug: string }>,
  existingLinks: Array<{ project_id: string; external_resource_id: string | null }>,
  existingEnvHints: Array<{ project_id: string; environment: string; key: string; masked_hint: string }>,
): VercelSyncPreviewItem[] {
  return discovered.map((item) => {
    const linked = existingLinks.find((l) => l.external_resource_id === item.id);
    const slugCandidate = slugifyName(item.name);
    const matched =
      (linked ? existingProjects.find((p) => p.id === linked.project_id) : undefined) ??
      existingProjects.find(
        (p) => p.slug === slugCandidate || p.name.toLowerCase() === item.name.toLowerCase(),
      );

    const envDiffs: SyncEnvDiffItem[] = [];
    for (const envEntry of item.envs) {
      for (const targetEnv of envEntry.targets) {
        if (envEntry.value === null) {
          envDiffs.push({
            key: envEntry.key,
            environment: targetEnv,
            action: "unreadable_remote",
            maskedHint: UNREADABLE_HINTS[envEntry.unreadableReason ?? "encrypted"],
            value: null,
            isSecret: envEntry.isSecret,
          });
          continue;
        }

        const hint = buildMaskedHint(envEntry.value, envEntry.isSecret);
        const existing = matched
          ? existingEnvHints.find(
              (ev) =>
                ev.project_id === matched.id &&
                ev.environment === targetEnv &&
                ev.key === envEntry.key,
            )
          : undefined;

        const action = !existing
          ? "create"
          : existing.masked_hint === hint
            ? "unchanged"
            : "update";

        envDiffs.push({
          key: envEntry.key,
          environment: targetEnv,
          action,
          maskedHint: hint,
          value: envEntry.value,
          isSecret: envEntry.isSecret,
        });
      }
    }

    return {
      vercelProjectId: item.id,
      name: item.name,
      framework: item.framework,
      repoUrl: item.repoUrl,
      prodUrl: item.prodUrl,
      dashboardUrl: item.dashboardUrl,
      matchedProjectId: matched?.id ?? null,
      matchedProjectName: matched?.name ?? null,
      projectAction: matched ? "link_existing" : "create_new",
      envDiffs,
    };
  });
}
