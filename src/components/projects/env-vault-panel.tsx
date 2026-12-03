"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, Eye, EyeOff, Plus, Trash2, Upload } from "lucide-react";
import { bulkImportEnvAction, deleteEnvVarAction, upsertEnvVarAction } from "@/actions/env-vars";
import { Badge } from "@/components/ui/badge";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderBadge } from "@/components/ui/provider-logo";
import { providerLabel } from "@/lib/providers";
import type {
  AccountRecord,
  EnvName,
  EnvSetRecord,
  EnvVarMetadataRecord,
} from "@/types/database";

interface EnvVaultPanelProps {
  projectId: string;
  canRevealSecrets: boolean;
  envSets: EnvSetRecord[];
  envVars: EnvVarMetadataRecord[];
  accounts: Pick<AccountRecord, "id" | "provider" | "label">[];
}

export function EnvVaultPanel({
  projectId,
  canRevealSecrets,
  envSets,
  envVars,
  accounts,
}: EnvVaultPanelProps) {
  const router = useRouter();
  const [selectedEnv, setSelectedEnv] = useState<EnvName>("local");
  const [revealedValues, setRevealedValues] = useState<Record<string, string>>({});
  const [busyVarId, setBusyVarId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [valueInput, setValueInput] = useState("");
  const [isSecretInput, setIsSecretInput] = useState(true);
  const [linkedAccountId, setLinkedAccountId] = useState("");
  const [savingVar, setSavingVar] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [rawEnvText, setRawEnvText] = useState("");
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [importing, setImporting] = useState(false);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const activeSet = envSets.find((s) => s.environment === selectedEnv);
  const activeVars = useMemo(() => {
    if (!activeSet) return [];
    return envVars.filter((v) => v.env_set_id === activeSet.id);
  }, [activeSet, envVars]);

  async function revealVar(envVarId: string): Promise<string | null> {
    setBusyVarId(envVarId);
    setErrorNote(null);
    try {
      const res = await fetch("/api/secrets/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "env_var", id: envVarId }),
      });
      const json = (await res.json()) as { value?: string; error?: string };
      if (!res.ok || typeof json.value !== "string") {
        setErrorNote(json.error ?? "Failed to reveal secret");
        return null;
      }
      setRevealedValues((prev) => ({ ...prev, [envVarId]: json.value as string }));
      return json.value;
    } finally {
      setBusyVarId(null);
    }
  }

  async function handleCopySingle(envVarId: string, key: string) {
    const val = revealedValues[envVarId] ?? (await revealVar(envVarId));
    if (val === null) return;
    try {
      await navigator.clipboard.writeText(val);
      setStatusNote(`Copied ${key} to clipboard (logged in audit trail).`);
    } catch {
      setErrorNote("The browser blocked clipboard access. Reveal the value and copy it by hand.");
    }
  }

  async function handleExport(mode: "copy" | "download") {
    if (!activeSet) return;
    setExporting(true);
    setErrorNote(null);
    setStatusNote(null);
    try {
      const res = await fetch(`/api/env-sets/${activeSet.id}/export`, { method: "POST" });
      const json = (await res.json()) as {
        content?: string;
        filename?: string;
        saveAs?: string;
        count?: number;
        error?: string;
      };
      if (!res.ok || typeof json.content !== "string") {
        setErrorNote(json.error ?? "Failed to export .env");
        return;
      }
      if (mode === "copy") {
        await navigator.clipboard.writeText(json.content);
        setStatusNote(
          `Copied ${json.count ?? 0} ${selectedEnv} keys. Paste into ${json.saveAs ?? ".env.local"}; this export was logged.`,
        );
      } else {
        const blob = new Blob([json.content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = json.filename ?? `.env.${selectedEnv}`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusNote(
          `Downloaded ${json.filename}. Rename it to ${json.saveAs ?? ".env.local"} in the project root; never commit it. This export was logged.`,
        );
      }
    } catch {
      setErrorNote("Export failed. Check your connection, or allow clipboard access, and try again.");
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveVar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingVar(true);
    setErrorNote(null);
    try {
      const res = await upsertEnvVarAction({
        projectId,
        environment: selectedEnv,
        key: keyInput,
        value: valueInput,
        isSecret: isSecretInput,
        linkedAccountId: linkedAccountId || null,
      });
      if (!res.ok) {
        setErrorNote(res.error);
        return;
      }
      setAddOpen(false);
      setKeyInput("");
      setValueInput("");
      setLinkedAccountId("");
      setStatusNote(`Saved ${keyInput} to ${selectedEnv}.`);
      router.refresh();
    } finally {
      setSavingVar(false);
    }
  }

  async function handleBulkImport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setImporting(true);
    setErrorNote(null);
    try {
      const res = await bulkImportEnvAction({
        projectId,
        environment: selectedEnv,
        rawEnvText,
        overwriteExisting,
      });
      if (!res.ok) {
        setErrorNote(res.error);
        return;
      }
      setImportOpen(false);
      setRawEnvText("");
      const d = res.data;
      setStatusNote(
        `Imported into ${selectedEnv}: ${d?.created ?? 0} created, ${d?.updated ?? 0} updated, ${d?.skipped ?? 0} skipped.`,
      );
      router.refresh();
    } finally {
      setImporting(false);
    }
  }

  async function handleDeleteVar(envVarId: string, key: string) {
    setErrorNote(null);
    const res = await deleteEnvVarAction(projectId, envVarId);
    if (!res.ok) {
      setErrorNote(res.error);
      return;
    }
    setStatusNote(`Deleted ${key} from ${selectedEnv}.`);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="segmented" role="group" aria-label="Environment">
          {(["local", "preview", "production"] as const).map((envName) => {
            const setForEnv = envSets.find((s) => s.environment === envName);
            const count = setForEnv
              ? envVars.filter((v) => v.env_set_id === setForEnv.id).length
              : 0;
            return (
              <button
                key={envName}
                type="button"
                aria-pressed={selectedEnv === envName}
                onClick={() => setSelectedEnv(envName)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                  selectedEnv === envName
                    ? "bg-white text-fg shadow-sm"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {envName} ({count})
              </button>
            );
          })}
        </div>

        {canRevealSecrets ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!activeSet || activeVars.length === 0 || exporting}
              onClick={() => handleExport("copy")}
              className="btn btn-glass btn-sm"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy .env</span>
            </button>
            <button
              type="button"
              disabled={!activeSet || activeVars.length === 0 || exporting}
              onClick={() => handleExport("download")}
              className="btn btn-glass btn-sm"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="btn btn-glass btn-sm"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Paste .env</span>
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="btn btn-primary btn-sm"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Key</span>
            </button>
          </div>
        ) : (
          <Badge tone="warning">Metadata-only access (secret reveal disabled)</Badge>
        )}
      </div>

      {statusNote ? (
        <p role="status" aria-live="polite" className="rounded-[14px] border border-success/25 bg-success-soft px-3 py-2 text-xs font-medium text-success-fg">
          {statusNote}
        </p>
      ) : null}

      {errorNote ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {errorNote}
        </p>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-label={`${selectedEnv} environment variables`}
        className="glass table-wrapper responsive-stack"
      >
        <table>
          <thead>
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              <th className="px-4 py-3">Key</th>
              <th className="px-4 py-3">Value (AES-256-GCM)</th>
              <th className="px-4 py-3">Linked Account</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-sm">
            {activeVars.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-fg-muted">
                  No keys stored for <span className="font-mono">{selectedEnv}</span> yet. Paste a
                  `.env` block or sync from Supabase / Vercel.
                </td>
              </tr>
            ) : (
              activeVars.map((item) => {
                const revealed = revealedValues[item.id];
                const linkedAcc = item.linked_account_id
                  ? accountMap.get(item.linked_account_id)
                  : undefined;

                return (
                  <tr key={item.id} className="hover:bg-white/50">
                    <td data-label="Key" className="px-4 py-3 font-mono text-xs font-medium text-fg">
                      {item.key}
                    </td>
                    <td data-label="Value" className="px-4 py-3 font-mono text-xs text-fg-muted">
                      {revealed !== undefined ? (
                        <span className="break-all text-success-fg">{revealed}</span>
                      ) : (
                        <span>{item.masked_hint}</span>
                      )}
                    </td>
                    <td data-label="Account" className="px-4 py-3 text-xs">
                      {linkedAcc ? (
                        <ProviderBadge provider={linkedAcc.provider}>{linkedAcc.label}</ProviderBadge>
                      ) : (
                        <span className="text-fg-subtle">Unlinked</span>
                      )}
                    </td>
                    <td data-label="Source" className="px-4 py-3 text-xs text-fg-muted">
                      {item.source}
                    </td>
                    <td data-label="Actions" className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {canRevealSecrets ? (
                          <>
                            <button
                              type="button"
                              disabled={busyVarId === item.id}
                              onClick={() => {
                                if (revealed !== undefined) {
                                  setRevealedValues((prev) => {
                                    const next = { ...prev };
                                    delete next[item.id];
                                    return next;
                                  });
                                } else {
                                  void revealVar(item.id);
                                }
                              }}
                              aria-label={revealed !== undefined ? `Hide ${item.key}` : `Reveal ${item.key}`}
                              className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                            >
                              {revealed !== undefined ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyVarId === item.id}
                              onClick={() => void handleCopySingle(item.id, item.key)}
                              aria-label={`Copy ${item.key}`}
                              className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteVar(item.id, item.key)}
                              aria-label={`Delete ${item.key}`}
                              className="btn btn-ghost btn-icon h-8 min-h-8 w-8 hover:!bg-danger-soft hover:!text-danger-fg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={`Add Key (${selectedEnv})`}
        description="Value is encrypted with AES-256-GCM before saving."
      >
        <form onSubmit={handleSaveVar} className="space-y-4">
          <div>
            <label htmlFor="env-key" className="field-label">
              Variable Name *
            </label>
            <input
              id="env-key"
              name="key"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
              placeholder="SUPABASE_SERVICE_ROLE_KEY"
              className="field font-mono"
            />
          </div>

          <div>
            <label htmlFor="env-val" className="field-label">
              Value *
            </label>
            <textarea
              id="env-val"
              name="value"
              rows={3}
              required
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              className="field font-mono"
            />
          </div>

          <div>
            <label htmlFor="env-account" className="field-label">
              Issuing Account (optional)
            </label>
            <select
              id="env-account"
              name="linkedAccountId"
              value={linkedAccountId}
              onChange={(e) => setLinkedAccountId(e.target.value)}
              className="field"
            >
              <option value="">None</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {providerLabel(acc.provider)} · {acc.label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={isSecretInput}
              onChange={(e) => setIsSecretInput(e.target.checked)}
              className="accent-accent"
            />
            <span>Mask value as secret in table view</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="btn btn-glass"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingVar}
              className="btn btn-primary"
            >
              {savingVar ? "Encrypting..." : "Save Key"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={`Paste .env (${selectedEnv})`}
        description="Parses KEY=VALUE pairs, auto-links matching project accounts, and encrypts every value."
      >
        <form onSubmit={handleBulkImport} className="space-y-4">
          <div>
            <label htmlFor="bulk-env" className="field-label">
              .env Content *
            </label>
            <textarea
              id="bulk-env"
              name="rawEnvText"
              rows={8}
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={rawEnvText}
              onChange={(e) => setRawEnvText(e.target.value)}
              placeholder={"NEXT_PUBLIC_SUPABASE_URL=https://...\nPAYSTACK_SECRET_KEY=sk_live_..."}
              className="field font-mono text-xs"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={overwriteExisting}
              onChange={(e) => setOverwriteExisting(e.target.checked)}
              className="accent-accent"
            />
            <span>Overwrite existing keys in {selectedEnv}</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="btn btn-glass"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing}
              className="btn btn-primary"
            >
              {importing ? "Encrypting & Importing..." : "Import Keys"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
