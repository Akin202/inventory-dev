"use client";

import Link from "next/link";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { Callout } from "@/components/ui/callout";
import { MIN_PASSWORD_LENGTH, validateNewPassword } from "@/lib/auth/password-policy";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

interface SetPasswordFormProps {
  /** True right after an invitee joins: greet them and offer to skip. */
  isWelcome: boolean;
}

/**
 * Sets or changes the signed-in user's password. Invitees create their
 * account through a magic link, so without this they could never use the
 * Email + Password tab.
 */
export function SetPasswordForm({ isWelcome }: SetPasswordFormProps) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setIsSaved(false);

    const problem = validateNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }

    setIsSaving(true);
    try {
      const { error: updateErr } = await createBrowserSupabaseClient().auth.updateUser({ password });
      if (updateErr) {
        setError(updateErr.message);
        return;
      }
      setIsSaved(true);
      setPassword("");
      setConfirm("");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section aria-labelledby="set-password-heading" className="glass mx-auto w-full max-w-[460px] p-6 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <span className="glass-tile flex h-10 w-10 items-center justify-center rounded-[14px]">
          <KeyRound className="h-5 w-5 text-accent" aria-hidden="true" />
        </span>
        <div>
          <h1 id="set-password-heading" className="text-xl font-semibold tracking-tight text-fg">
            {isWelcome ? "Welcome to the workspace" : "Set your password"}
          </h1>
          <p className="mt-0.5 text-xs text-fg-muted">
            {isWelcome
              ? "Set a password so you can sign in without waiting for an email next time."
              : "Use it with the Email + Password tab. Magic links keep working too."}
          </p>
        </div>
      </div>

      {/* method="post": a non-hydrated submit must never put the password in the URL. */}
      <form method="post" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="new-password" className="field-label">
            New password
          </label>
          <input
            id="new-password"
            name="new-password"
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="field"
          />
          <p className="mt-1.5 text-[11px] text-fg-subtle">At least {MIN_PASSWORD_LENGTH} characters.</p>
        </div>
        <div>
          <label htmlFor="confirm-password" className="field-label">
            Confirm password
          </label>
          <input
            id="confirm-password"
            name="confirm-password"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="field"
          />
        </div>

        {error ? <Callout tone="danger">{error}</Callout> : null}
        {isSaved ? (
          <Callout tone="success">Password saved. You can now sign in with Email + Password.</Callout>
        ) : null}

        <button type="submit" disabled={isSaving} className="btn btn-primary mt-2 h-11 w-full text-sm">
          {isSaving ? "Saving..." : "Save password"}
        </button>
      </form>

      <div className="mt-5 text-center">
        <Link href="/" className="text-xs font-medium text-fg-muted hover:text-fg">
          {isWelcome ? "Skip for now" : "Back to projects"}
        </Link>
      </div>
    </section>
  );
}
