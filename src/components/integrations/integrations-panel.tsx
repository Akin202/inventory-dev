"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Plus, RefreshCw, Trash2 } from "lucide-react";
import { deleteProviderConnectionAction, saveProviderConnectionAction } from "@/actions/team";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderLogo } from "@/components/ui/provider-logo";
import { providerLabel } from "@/lib/providers";
import type { ProviderConnectionSummary, SyncProvider } from "@/types/database";

interface SyncPreviewEnvDiff {
  key: string;
  environment: string;
  action: string;
  maskedHint: string;
}

interface SyncPreviewEntry {
  ref?: string;
  vercelProjectId?: string;
  name: string;
  projectAction: "link_existing" | "create_new";
  matchedProjectName: string | null;
  envDiffs: SyncPreviewEnvDiff[];
}

export function IntegrationsPanel({
  connections,
}: {
  connections: ProviderConnectionSummary[];
}) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [provider, setProvider] = useState<SyncProvider>("supabase");
  const [label, setLabel] = useState("");
  const [token, setToken] = useState("");
  const [teamId, setTeamId] = useState("");
  const [saving, setSaving] = useState(false);

  const [busyConnId, setBusyConnId] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    connectionId: string;
    provider: SyncProvider;
    items: SyncPreviewEntry[];
  } | null>(null);
  const [selectedRefs, setSelectedRefs] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSaveConnection(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    try {
      const res = await saveProviderConnectionAction({
        provider,
        label,
        token,
        teamId: provider === "vercel" ? teamId : null,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      setModalOpen(false);
      setLabel("");
      setToken("");
      setTeamId("");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handlePreviewSync(conn: ProviderConnectionSummary) {
    setBusyConnId(conn.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/connectors/${conn.provider}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: conn.id, mode: "preview" }),
      });
      const json = (await res.json()) as {
        preview?: SyncPreviewEntry[];
        error?: string;
      };
      if (!res.ok || !json.preview) {
        setErrorMessage(json.error ?? "Sync preview failed");
        return;
      }
      const items = json.preview;
      setPreviewData({ connectionId: conn.id, provider: conn.provider, items });
      setSelectedRefs(
        items
          .map((i) => i.ref ?? i.vercelProjectId ?? "")
          .filter((id) => id !== ""),
      );
    } finally {
      setBusyConnId(null);
    }
  }

  async function handleApplySync() {
    if (!previewData) return;
    setBusyConnId(previewData.connectionId);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/connectors/${previewData.provider}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionId: previewData.connectionId,
          mode: "apply",
          selectedRefs,
        }),
      });
      const json = (await res.json()) as {
        projectsLinked?: number;
        varsApplied?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(json.error ?? "Apply sync failed");
        return;
      }
      setStatusMessage(
        `Applied ${previewData.provider} sync: ${json.projectsLinked ?? 0} projects linked, ${json.varsApplied ?? 0} env keys encrypted and stored.`,
      );
      setPreviewData(null);
      router.refresh();
    } finally {
      setBusyConnId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Integrations</p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Sync</h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            Store encrypted access tokens, preview remote project & env diffs, and sync cleanly.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="btn btn-primary"
        >
          <Plus className="h-4 w-4" />
          <span>Add Token Connection</span>
        </button>
      </div>

      {statusMessage ? (
        <p role="status" className="rounded-[14px] border border-success/25 bg-success-soft px-3 py-2 text-xs font-medium text-success-fg">
          {statusMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {errorMessage}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {connections.length === 0 ? (
          <div className="glass-inset col-span-full border-dashed p-10 text-center text-sm text-fg-muted">
            No Supabase or Vercel token connections saved yet.
          </div>
        ) : (
          connections.map((conn) => (
            <div key={conn.id} className="glass space-y-3 p-5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-3">
                    <ProviderLogo provider={conn.provider} size="lg" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                        {providerLabel(conn.provider)}
                      </p>
                      <h2 className="text-base font-semibold text-fg">{conn.label}</h2>
                    </div>
                  </div>
                  {conn.team_id ? (
                    <p className="mt-1 font-mono text-xs text-fg-muted">Team: {conn.team_id}</p>
                  ) : null}
                  <p className="mt-1 text-xs text-fg-subtle">
                    {conn.last_sync_status ?? "Never synced"}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyConnId === conn.id}
                    onClick={() => void handlePreviewSync(conn)}
                    className="btn btn-glass btn-sm"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${busyConnId === conn.id ? "animate-spin" : ""}`} />
                    <span>Preview Sync</span>
                  </button>
                  <ConfirmButton
                    label={`Delete ${conn.label}`}
                    className="btn btn-ghost btn-icon h-8 min-h-8 w-8 hover:!bg-danger-soft hover:!text-danger-fg"
                    onConfirm={async () => {
                      setErrorMessage(null);
                      const res = await deleteProviderConnectionAction(conn.id);
                      if (!res.ok) setErrorMessage(res.error);
                      router.refresh();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </ConfirmButton>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {previewData ? (
        <section className="glass space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-fg">
                Sync Diff Preview ({previewData.provider})
              </h2>
              <p className="text-xs text-fg-muted">
                Select discovered projects to link or create and import non-unchanged env keys.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                className="btn btn-glass btn-sm"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={selectedRefs.length === 0 || busyConnId !== null}
                onClick={() => void handleApplySync()}
                className="btn btn-primary btn-sm"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Apply Selected ({selectedRefs.length})</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {previewData.items.map((item) => {
              const refId = item.ref ?? item.vercelProjectId ?? item.name;
              const checked = selectedRefs.includes(refId);
              return (
                <div key={refId} className="glass-inset space-y-2 p-3">
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-sm font-medium text-fg">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedRefs((prev) =>
                            e.target.checked
                              ? [...prev, refId]
                              : prev.filter((id) => id !== refId),
                          );
                        }}
                        className="accent-accent"
                      />
                      <span>{item.name}</span>
                      <span className="font-mono text-xs text-fg-subtle">({refId})</span>
                    </label>
                    <Badge tone={item.projectAction === "link_existing" ? "success" : "accent"}>
                      {item.projectAction === "link_existing"
                        ? `Link to ${item.matchedProjectName}`
                        : "Create new project"}
                    </Badge>
                  </div>

                  {item.envDiffs.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pl-6">
                      {item.envDiffs.map((diff) => {
                        const isSkipped = diff.action === "unreadable_remote";
                        return (
                          <span key={`${diff.environment}-${diff.key}`} title={isSkipped ? diff.maskedHint : undefined}>
                            <Badge
                              tone={
                                diff.action === "create"
                                  ? "success"
                                  : diff.action === "update"
                                    ? "warning"
                                    : "neutral"
                              }
                            >
                              {diff.environment}:{diff.key} ({isSkipped ? "skipped" : diff.action})
                            </Badge>
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  <SkippedKeysNote diffs={item.envDiffs} />
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Sync Connection"
        description="Tokens are encrypted with your org DEK and never exposed to client browsers."
      >
        <form onSubmit={handleSaveConnection} className="space-y-4">
          <div>
            <label htmlFor="conn-provider" className="field-label">
              Provider
            </label>
            <select
              id="conn-provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value as SyncProvider)}
              className="field"
            >
              <option value="supabase">Supabase Management API</option>
              <option value="vercel">Vercel REST API</option>
            </select>
          </div>
          <div>
            <label htmlFor="conn-label" className="field-label">
              Connection Label *
            </label>
            <input
              id="conn-label"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="FlagIQ Supabase PAT"
              className="field"
            />
          </div>
          {provider === "vercel" ? (
            <div>
              <label htmlFor="conn-team" className="field-label">
                Vercel Team ID (optional)
              </label>
              <input
                id="conn-team"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                placeholder="team_..."
                className="field font-mono"
              />
            </div>
          ) : null}
          <div>
            <label htmlFor="conn-token" className="field-label">
              Personal Access Token *
            </label>
            <input
              id="conn-token"
              type="password"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="field font-mono"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="btn btn-glass"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn btn-primary"
            >
              {saving ? "Encrypting..." : "Save Connection"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

/**
 * Vercel never returns Sensitive values, and some stay encrypted. Those keys
 * are skipped (never stored), so tell the admin to add them by hand.
 */
function SkippedKeysNote({ diffs }: { diffs: SyncPreviewEnvDiff[] }) {
  const skipped = diffs.filter((diff) => diff.action === "unreadable_remote");
  if (skipped.length === 0) return null;

  const counts = skipped.reduce<Record<string, number>>((acc, diff) => {
    const reason = /sensitive/i.test(diff.maskedHint)
      ? "Sensitive on Vercel"
      : /empty/i.test(diff.maskedHint)
        ? "empty"
        : "still encrypted";
    return { ...acc, [reason]: (acc[reason] ?? 0) + 1 };
  }, {});
  const summary = Object.entries(counts)
    .map(([reason, n]) => `${n} ${reason}`)
    .join(", ");

  return (
    <p className="pl-6 text-[11px] leading-relaxed text-fg-muted">
      {skipped.length} {skipped.length === 1 ? "key" : "keys"} skipped ({summary}). Vercel does not
      reveal these, so nothing is stored for them. Add them from the project&apos;s env vault with
      Import.
    </p>
  );
}
