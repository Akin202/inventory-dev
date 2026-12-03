"use client";

import { useState } from "react";
import { createAccountAction, updateAccountAction } from "@/actions/accounts";
import { ProviderLogo } from "@/components/ui/provider-logo";
import { ACCOUNT_PROVIDERS, PROVIDER_META } from "@/lib/providers";
import type { AccountProvider, AccountRecord } from "@/types/database";

type CredentialsMode = "keep" | "replace" | "clear";

interface AccountFormProps {
  /** Present when editing; absent when creating. The stored login is never sent here. */
  initial?: Pick<
    AccountRecord,
    "id" | "provider" | "label" | "account_identifier" | "external_id" | "dashboard_url" | "notes" | "has_credentials"
  >;
  onDone: () => void;
  onCancel: () => void;
}

const fieldClass = "field";
const labelClass = "field-label";
const LOGIN_HELP =
  "Encrypted before it is stored. Admins, and developers assigned to a project using this account, can reveal it; every reveal is logged.";

export function AccountForm({ initial, onDone, onCancel }: AccountFormProps) {
  const isEditing = Boolean(initial);
  const [provider, setProvider] = useState<AccountProvider>(initial?.provider ?? "supabase");
  const [label, setLabel] = useState(initial?.label ?? "");
  const [accountIdentifier, setAccountIdentifier] = useState(initial?.account_identifier ?? "");
  const [externalId, setExternalId] = useState(initial?.external_id ?? "");
  const [dashboardUrl, setDashboardUrl] = useState(initial?.dashboard_url ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [credentialsSecret, setCredentialsSecret] = useState("");
  const [credentialsMode, setCredentialsMode] = useState<CredentialsMode>(
    initial?.has_credentials ? "keep" : "replace",
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    const base = { provider, label, accountIdentifier, externalId, dashboardUrl, notes };
    try {
      let res;
      if (initial) {
        // Editing an account without a stored login: an empty box means "leave it empty".
        const mode: CredentialsMode =
          credentialsMode === "replace" && credentialsSecret.trim() === "" && !initial.has_credentials
            ? "keep"
            : credentialsMode;
        res = await updateAccountAction(initial.id, { ...base, credentialsMode: mode, credentialsSecret });
      } else {
        res = await createAccountAction({ ...base, credentialsSecret });
      }
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setCredentialsSecret("");
      onDone();
    } catch {
      setFormError("Could not save. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const showLoginInput = !isEditing || credentialsMode === "replace";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="acc-provider" className={labelClass}>Provider *</label>
          <div className="flex items-center gap-2">
            <ProviderLogo provider={provider} size="lg" />
            <select id="acc-provider" value={provider} onChange={(e) => setProvider(e.target.value as AccountProvider)} className={fieldClass}>
              {ACCOUNT_PROVIDERS.map((p) => (
                <option key={p} value={p}>{PROVIDER_META[p].label}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="acc-label" className={labelClass}>Label *</label>
          <input id="acc-label" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="FlagIQ main Supabase" className={fieldClass} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="acc-ident" className={labelClass}>Account email / handle *</label>
          <input id="acc-ident" required autoCorrect="off" autoCapitalize="none" spellCheck={false} value={accountIdentifier} onChange={(e) => setAccountIdentifier(e.target.value)} placeholder="ops@flagiq.org" className={`${fieldClass} font-mono`} />
        </div>
        <div>
          <label htmlFor="acc-ext" className={labelClass}>Org / team ID</label>
          <input id="acc-ext" value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="team_..." className={`${fieldClass} font-mono`} />
        </div>
      </div>

      <div>
        <label htmlFor="acc-url" className={labelClass}>Dashboard URL</label>
        <input id="acc-url" type="url" value={dashboardUrl} onChange={(e) => setDashboardUrl(e.target.value)} placeholder="https://supabase.com/dashboard/..." className={fieldClass} />
      </div>

      <fieldset className="glass-tile space-y-2 p-3">
        <legend className="px-1 text-xs font-medium text-fg-muted">Stored login</legend>
        {isEditing && initial?.has_credentials ? (
          <div className="flex flex-wrap gap-4 text-xs text-fg" role="radiogroup" aria-label="What to do with the stored login">
            {([
              ["keep", "Keep current login"],
              ["replace", "Replace (rotated password)"],
              ["clear", "Remove stored login"],
            ] as const).map(([value, text]) => (
              <label key={value} className="inline-flex items-center gap-1.5">
                <input type="radio" name="credentials-mode" value={value} checked={credentialsMode === value} onChange={() => setCredentialsMode(value)} className="accent-accent" />
                <span>{text}</span>
              </label>
            ))}
          </div>
        ) : null}
        {showLoginInput ? (
          <div>
            <label htmlFor="acc-creds" className="sr-only">Login / password</label>
            <textarea
              id="acc-creds"
              rows={2}
              autoComplete="off"
              spellCheck={false}
              value={credentialsSecret}
              onChange={(e) => setCredentialsSecret(e.target.value)}
              placeholder="email + password, recovery codes, 2FA notes…"
              className={`${fieldClass} font-mono text-xs`}
            />
          </div>
        ) : null}
        <p className="text-xs text-fg-subtle">{LOGIN_HELP}</p>
      </fieldset>

      <div>
        <label htmlFor="acc-notes" className={labelClass}>Notes</label>
        <input id="acc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldClass} />
      </div>

      {formError ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {formError}
        </p>
      ) : null}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="btn btn-glass">
          Cancel
        </button>
        <button type="submit" disabled={isSubmitting} className="btn btn-primary">
          {isSubmitting ? "Saving…" : isEditing ? "Save changes" : "Add account"}
        </button>
      </div>
    </form>
  );
}
