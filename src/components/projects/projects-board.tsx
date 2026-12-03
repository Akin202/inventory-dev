"use client";

import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import clsx from "clsx";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { ProjectCard } from "@/components/projects/project-card";
import { RegistryStats } from "@/components/projects/registry-stats";
import type { ProjectSummary } from "@/lib/inventory-queries";
import type { OrgRole } from "@/types/database";

interface ProjectsBoardProps {
  projects: ProjectSummary[];
  accountsCount: number;
  subscriptionsCount: number;
  envVarsCount: number;
  role: OrgRole;
}

const STATUS_FILTERS = ["all", "active", "paused", "archived"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

export function ProjectsBoard({
  projects,
  accountsCount,
  subscriptionsCount,
  envVarsCount,
  role,
}: ProjectsBoardProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.client_name ?? "").toLowerCase().includes(q) ||
        p.linkedAccounts.some(
          (a) =>
            a.label.toLowerCase().includes(q) ||
            (a.external_resource_id ?? "").toLowerCase().includes(q),
        )
      );
    });
  }, [projects, search, statusFilter]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Registry</p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Projects</h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            Every FlagIQ build linked to its Supabase IDs, accounts, subscriptions, and encrypted
            env sets.
          </p>
        </div>

        {role === "admin" ? (
          <button type="button" onClick={() => setIsCreateOpen(true)} className="btn btn-primary">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Project</span>
          </button>
        ) : null}
      </div>

      <RegistryStats
        projectsCount={projects.length}
        accountsCount={accountsCount}
        envVarsCount={envVarsCount}
        subscriptionsCount={subscriptionsCount}
      />

      <search className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by project, client, or Supabase ref..."
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Filter projects"
            className="field rounded-full pl-10"
          />
        </div>

        <div className="segmented" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={clsx(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors",
                statusFilter === status
                  ? "bg-white text-fg shadow-sm"
                  : "text-fg-muted hover:text-fg",
              )}
            >
              {status}
            </button>
          ))}
        </div>
      </search>

      {filtered.length === 0 ? (
        <div className="glass-inset border-dashed p-10 text-center">
          <p className="text-sm text-fg-muted">
            {projects.length === 0
              ? "No projects in your registry yet. Create a project or sync from Supabase / Vercel."
              : "No projects match your current filter."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((project, index) => (
            <ProjectCard key={project.id} project={project} isFeatured={index === 0} />
          ))}
        </div>
      )}

      <NewProjectDialog open={isCreateOpen} onClose={() => setIsCreateOpen(false)} />
    </div>
  );
}
