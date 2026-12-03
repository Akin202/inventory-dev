"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ExternalLink, FolderGit2, Link2, Plus, Trash2, Users } from "lucide-react";
import {
  linkAccountToProjectAction,
  removeProjectMemberAction,
  unlinkProjectAccountAction,
  upsertProjectMemberAction,
} from "@/actions/projects";
import { RevealLoginButton } from "@/components/accounts/reveal-login-button";
import { EnvVaultPanel } from "@/components/projects/env-vault-panel";
import { ProjectSubscriptionsPanel } from "@/components/projects/project-subscriptions-panel";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderLogo } from "@/components/ui/provider-logo";
import { providerLabel } from "@/lib/providers";
import type {
  AccountRecord,
  EnvSetRecord,
  EnvVarMetadataRecord,
  OrgRole,
  ProjectAccountRecord,
  ProjectRecord,
  SubscriptionRecord,
} from "@/types/database";

interface ProjectCommandCenterProps {
  role: OrgRole;
  project: ProjectRecord;
  canRevealSecrets: boolean;
  linkedAccounts: Array<
    ProjectAccountRecord & {
      account: Pick<AccountRecord, "id" | "provider" | "label" | "account_identifier" | "dashboard_url"> & {
        has_credentials: boolean;
      };
    }
  >;
  allAccounts: Pick<AccountRecord, "id" | "provider" | "label" | "account_identifier">[];
  subscriptions: SubscriptionRecord[];
  allSubscriptions: Array<Pick<SubscriptionRecord, "id" | "vendor_name" | "plan_name" | "status">>;
  today: string;
  envSets: EnvSetRecord[];
  envVars: EnvVarMetadataRecord[];
  projectMembers: Array<{
    id: string;
    user_id: string;
    can_reveal_secrets: boolean;
    email: string;
    full_name: string | null;
  }>;
  orgMembers: Array<{
    user_id: string;
    role: OrgRole;
    email: string;
    full_name: string | null;
  }>;
}

export function ProjectCommandCenter({
  role,
  project,
  canRevealSecrets,
  linkedAccounts,
  allAccounts,
  subscriptions,
  allSubscriptions,
  today,
  envSets,
  envVars,
  projectMembers,
  orgMembers,
}: ProjectCommandCenterProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"env" | "stack" | "subs">("env");
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [memberModalOpen, setMemberModalOpen] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState(allAccounts[0]?.id ?? "");
  const [roleLabel, setRoleLabel] = useState("primary_db");
  const [externalResourceId, setExternalResourceId] = useState("");
  const [externalResourceUrl, setExternalResourceUrl] = useState("");

  const [selectedUserId, setSelectedUserId] = useState(
    orgMembers.find((m) => m.role === "developer")?.user_id ?? orgMembers[0]?.user_id ?? "",
  );
  const [memberCanReveal, setMemberCanReveal] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  async function handleLinkAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setActionError(null);
    const res = await linkAccountToProjectAction({
      projectId: project.id,
      accountId: selectedAccountId,
      roleLabel,
      externalResourceId,
      externalResourceUrl,
    });
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setLinkModalOpen(false);
    setExternalResourceId("");
    setExternalResourceUrl("");
    router.refresh();
  }

  async function handleAssignMember(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setActionError(null);
    const res = await upsertProjectMemberAction({
      projectId: project.id,
      userId: selectedUserId,
      canRevealSecrets: memberCanReveal,
    });
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setMemberModalOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/"
            className="btn btn-ghost btn-sm mb-3 -ml-3"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All projects</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-4xl font-semibold tracking-tight text-fg">{project.name}</h1>
            <Badge tone={project.status === "active" ? "success" : "warning"}>
              {project.status}
            </Badge>
            {project.github_identity ? (
              <Badge tone="neutral">
                <FolderGit2 className="h-3 w-3" />
                {project.github_identity}
              </Badge>
            ) : null}
          </div>
          {project.description ? (
            <p className="mt-2 max-w-2xl break-words text-sm leading-relaxed text-fg-muted">{project.description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {project.repo_url ? (
            <a
              href={project.repo_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-glass btn-sm"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {project.prod_url ? (
            <a
              href={project.prod_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-glass btn-sm"
            >
              <span>Live Site</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Project sections"
        className="segmented w-full overflow-x-auto sm:w-fit"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "env"}
          onClick={() => setTab("env")}
          className="whitespace-nowrap"
        >
          Environment Vault ({envVars.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "stack"}
          onClick={() => setTab("stack")}
          className="whitespace-nowrap"
        >
          Linked Accounts & Team ({linkedAccounts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "subs"}
          onClick={() => setTab("subs")}
          className="whitespace-nowrap"
        >
          Subscriptions ({subscriptions.length})
        </button>
      </div>

      {actionError ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {actionError}
        </p>
      ) : null}

      <div role="tabpanel" hidden={tab !== "env"}>
        <EnvVaultPanel
          projectId={project.id}
          canRevealSecrets={canRevealSecrets}
          envSets={envSets}
          envVars={envVars}
          accounts={allAccounts}
        />
      </div>

      <div role="tabpanel" hidden={tab !== "stack"} className="space-y-6">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-fg">Linked Accounts</h2>
            {role === "admin" ? (
              <button
                type="button"
                disabled={allAccounts.length === 0}
                onClick={() => setLinkModalOpen(true)}
                className="btn btn-primary btn-sm"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Link Account</span>
              </button>
            ) : null}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {linkedAccounts.length === 0 ? (
              <p className="glass-inset border-dashed p-6 text-center text-xs text-fg-muted">
                No accounts linked to this project yet.
              </p>
            ) : (
              linkedAccounts.map((link) => (
                <div
                  key={link.id}
                  className="glass-tile flex items-start justify-between p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <ProviderLogo provider={link.account.provider} size="md" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                          {providerLabel(link.account.provider)}
                        </p>
                        <span className="text-sm font-medium text-fg">{link.account.label}</span>
                      </div>
                    </div>
                    <p className="text-xs text-fg-muted">
                      Role: <span className="font-mono text-fg">{link.role_label}</span> · Account:{" "}
                      {link.account.account_identifier}
                    </p>
                    {link.external_resource_id ? (
                      <p className="font-mono text-xs text-success-fg">
                        Resource ID: {link.external_resource_id}
                      </p>
                    ) : null}
                    {link.account.has_credentials && canRevealSecrets ? (
                      <div className="pt-1">
                        <RevealLoginButton accountId={link.account.id} accountLabel={link.account.label} />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(link.external_resource_url ?? link.account.dashboard_url) ? (
                      <a
                        href={(link.external_resource_url ?? link.account.dashboard_url) as string}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open dashboard"
                        className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                    {role === "admin" ? (
                      <ConfirmButton
                        label={`Unlink ${link.account.label}`}
                        confirmText="Confirm unlink"
                        className="btn btn-ghost btn-icon h-8 min-h-8 w-8 hover:!bg-danger-soft hover:!text-danger-fg"
                        onConfirm={async () => {
                          setActionError(null);
                          const res = await unlinkProjectAccountAction(link.id);
                          if (!res.ok) setActionError(res.error);
                          router.refresh();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </ConfirmButton>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
              <Users className="h-4 w-4 text-fg-muted" />
              <span>Assigned Developers</span>
            </h2>
            {role === "admin" ? (
              <button
                type="button"
                onClick={() => setMemberModalOpen(true)}
                className="btn btn-glass btn-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Assign Developer</span>
              </button>
            ) : null}
          </div>

          <div className="glass-tile divide-y divide-border/70">
            {projectMembers.length === 0 ? (
              <p className="p-4 text-xs text-fg-muted">
                Only org admins can access this project until developers are assigned.
              </p>
            ) : (
              projectMembers.map((pm) => (
                <div key={pm.id} className="flex items-center justify-between px-4 py-3 text-xs">
                  <div>
                    <span className="font-medium text-fg">{pm.full_name ?? pm.email}</span>{" "}
                    <span className="text-fg-muted">({pm.email})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={pm.can_reveal_secrets ? "success" : "warning"}>
                      {pm.can_reveal_secrets ? "Can reveal secrets" : "Metadata only"}
                    </Badge>
                    {role === "admin" ? (
                      <ConfirmButton
                        label={`Remove ${pm.email} from this project`}
                        confirmText="Confirm remove"
                        onConfirm={async () => {
                          setActionError(null);
                          const res = await removeProjectMemberAction(project.id, pm.user_id);
                          if (!res.ok) setActionError(res.error);
                          router.refresh();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </ConfirmButton>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <div role="tabpanel" hidden={tab !== "subs"}>
        <ProjectSubscriptionsPanel
          projectId={project.id}
          role={role}
          subscriptions={subscriptions}
          allSubscriptions={allSubscriptions}
          today={today}
        />
      </div>

      <ModalDialog
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title="Link Account to Project"
      >
        <form onSubmit={handleLinkAccount} className="space-y-4">
          <div>
            <label htmlFor="link-account-select" className="field-label">
              Account *
            </label>
            <select
              id="link-account-select"
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="field"
            >
              {allAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {providerLabel(acc.provider)} · {acc.label} ({acc.account_identifier})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="link-role" className="field-label">
              Role Label *
            </label>
            <input
              id="link-role"
              required
              value={roleLabel}
              onChange={(e) => setRoleLabel(e.target.value)}
              placeholder="primary_db, hosting, payments, email"
              className="field font-mono"
            />
          </div>
          <div>
            <label htmlFor="link-res-id" className="field-label">
              External Resource ID (e.g. Supabase ref)
            </label>
            <input
              id="link-res-id"
              value={externalResourceId}
              onChange={(e) => setExternalResourceId(e.target.value)}
              placeholder="xnklaxkbpnyrvuontxjk"
              className="field font-mono"
            />
          </div>
          <div>
            <label htmlFor="link-res-url" className="field-label">
              Dashboard Resource URL
            </label>
            <input
              id="link-res-url"
              type="url"
              value={externalResourceUrl}
              onChange={(e) => setExternalResourceUrl(e.target.value)}
              placeholder="https://supabase.com/dashboard/project/..."
              className="field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="btn btn-glass"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
            >
              Link Account
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        title="Assign Developer to Project"
      >
        <form onSubmit={handleAssignMember} className="space-y-4">
          <div>
            <label htmlFor="assign-user" className="field-label">
              Team Member
            </label>
            <select
              id="assign-user"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="field"
            >
              {orgMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.email} ({m.role})
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={memberCanReveal}
              onChange={(e) => setMemberCanReveal(e.target.checked)}
              className="accent-accent"
            />
            <span>Allow revealing and exporting decrypted env secrets</span>
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMemberModalOpen(false)}
              className="btn btn-glass"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
            >
              Save Access
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
