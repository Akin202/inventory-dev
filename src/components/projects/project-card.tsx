import Link from "next/link";
import clsx from "clsx";
import { ArrowUpRight, ExternalLink, FolderGit2, KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ProviderLogo } from "@/components/ui/provider-logo";
import { providerLabel } from "@/lib/providers";
import type { ProjectSummary } from "@/lib/inventory-queries";

const STATUS_TONE = {
  active: "success",
  paused: "warning",
  archived: "neutral",
} as const;

interface ProjectCardProps {
  project: ProjectSummary;
  /** The lead tile in the bento grid: wider, larger title, full notes. */
  isFeatured?: boolean;
}

export function ProjectCard({ project, isFeatured = false }: ProjectCardProps) {
  const totalEnvs =
    project.envCounts.local + project.envCounts.preview + project.envCounts.production;
  const tone = STATUS_TONE[project.status as keyof typeof STATUS_TONE] ?? "neutral";

  return (
    <article
      className={clsx(
        "glass group flex flex-col justify-between p-5 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5",
        isFeatured && "md:col-span-2 lg:p-7",
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/projects/${project.slug}`}
              className={clsx(
                "block truncate font-semibold tracking-tight text-fg after:absolute after:inset-0 after:rounded-[inherit] after:content-['']",
                isFeatured ? "text-2xl" : "text-base",
              )}
            >
              {project.name}
            </Link>
            <p className="mt-1 truncate text-xs text-fg-muted">
              {project.client_name ? `${project.client_name} · ` : ""}
              <span className="font-mono">{project.slug}</span>
            </p>
          </div>
          <Badge tone={tone}>{project.status}</Badge>
        </div>

        {project.description ? (
          <p
            className={clsx(
              "mt-3 break-words text-[13px] leading-relaxed text-fg-muted",
              isFeatured ? "line-clamp-3 max-w-2xl" : "line-clamp-2",
            )}
          >
            {project.description}
          </p>
        ) : null}

        {project.linkedAccounts.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {project.linkedAccounts.map((acc) => (
              <Badge key={acc.id} tone="neutral" className="!gap-1.5 !pl-0.5">
                <ProviderLogo provider={acc.provider} size="xs" className="!rounded-full" />
                <span className="sr-only">{providerLabel(acc.provider)}:</span>
                <span>{acc.external_resource_id ?? acc.label}</span>
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-3.5 text-xs text-fg-muted">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex shrink-0 items-center gap-1 font-medium">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            {totalEnvs} keys
          </span>
          {project.github_identity ? (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px]">
              <FolderGit2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{project.github_identity}</span>
            </span>
          ) : null}
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-1">
          {project.prod_url ? (
            <a
              href={project.prod_url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${project.name} live site`}
              className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
          <span
            aria-hidden="true"
            className="grid h-8 w-8 place-items-center rounded-full bg-white/70 text-fg-muted transition-colors group-hover:bg-accent group-hover:text-white"
          >
            <ArrowUpRight className="h-4 w-4" />
          </span>
        </div>
      </div>
    </article>
  );
}
