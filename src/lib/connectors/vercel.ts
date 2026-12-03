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
  key: z.string().min(1),
  value: z.string().optional(),
  type: z.string().optional(),
  target: z.union([z.array(z.string()), z.string()]).optional(),
});

export interface DiscoveredVercelEnv {
  key: string;
  value: string | null;
  targets: EnvName[];
  isSecret: boolean;
}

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
        const envQs = teamId
          ? `?teamId=${encodeURIComponent(teamId)}&decrypt=true`
          : "?decrypt=true";
        const envRes = await fetchImpl(
          `${VERCEL_API_BASE}/v9/projects/${encodeURIComponent(proj.id)}/env${envQs}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (envRes.ok) {
          const parsedEnvs = z
            .object({ envs: z.array(vercelEnvSchema) })
            .parse(await envRes.json());
          envs = parsedEnvs.envs.map((item) => ({
            key: item.key,
            value: typeof item.value === "string" ? item.value : null,
            targets: mapVercelTargets(item.target),
            isSecret: item.type === "encrypted" || item.type === "secret" || isLikelySecretKey(item.key),
          }));
        }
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
            maskedHint: "•••• (encrypted on Vercel)",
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
