"use client";

import { useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";

interface RevealLoginButtonProps {
  accountId: string;
  accountLabel: string;
}

/**
 * Reveals a stored account login through the audited reveal API.
 * The value lives only in this component's state and is dropped on hide.
 */
export function RevealLoginButton({ accountId, accountLabel }: RevealLoginButtonProps) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  async function handleReveal() {
    setError(null);
    setIsLoading(true);
    try {
      const res = await fetch("/api/secrets/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "account_credentials", id: accountId }),
      });
      const json = (await res.json()) as { value?: string; error?: string };
      if (!res.ok || typeof json.value !== "string") {
        setError(json.error ?? "Could not reveal this login");
        return;
      }
      setValue(json.value);
    } catch {
      setError("Network error while revealing this login");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCopy() {
    if (value === null) return;
    try {
      await navigator.clipboard.writeText(value);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 1500);
    } catch {
      setError("Clipboard is unavailable; select the text instead");
    }
  }

  if (value === null) {
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => void handleReveal()}
          disabled={isLoading}
          aria-label={`Reveal stored login for ${accountLabel}`}
          className="inline-flex items-center gap-1.5 text-xs text-accent-fg hover:text-accent-fg disabled:opacity-60"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden />
          <span>{isLoading ? "Revealing…" : "Reveal stored login"}</span>
        </button>
        {error ? (
          <p role="alert" className="text-xs text-danger-fg">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <pre className="glass-inset whitespace-pre-wrap break-all p-2.5 font-mono text-xs text-success-fg">
        {value}
      </pre>
      <div className="flex items-center gap-3 text-xs">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-fg-muted hover:text-fg"
        >
          {isCopied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          <span>{isCopied ? "Copied" : "Copy"}</span>
        </button>
        <button
          type="button"
          onClick={() => setValue(null)}
          className="inline-flex items-center gap-1 text-fg-muted hover:text-fg"
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden />
          <span>Hide</span>
        </button>
        <span className="text-fg-muted">This reveal was logged.</span>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
