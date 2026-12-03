"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Callout } from "@/components/ui/callout";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export function LoginForm({ nextPath = "/" }: { nextPath?: string }) {
  const router = useRouter();
  // Invitees have no account (and so no password) until their first magic link.
  const isInvite = nextPath.startsWith("/invite/");
  const [mode, setMode] = useState<"password" | "magic">(isInvite ? "magic" : "password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setLoading(true);

    try {
      const supabase = createBrowserSupabaseClient();
      if (mode === "magic") {
        const redirectTo = `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(nextPath)}`;
        const { error: otpErr } = await supabase.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo: redirectTo,
            // Only invite links may create new accounts; everyone else must
            // already exist. Server guards still deny any account without a
            // membership, so this is hygiene, not the access control.
            shouldCreateUser: isInvite,
          },
        });
        if (otpErr) {
          setError(otpErr.message);
        } else {
          // PKCE: the code verifier lives in this browser's cookies, so the
          // link only completes sign-in in the browser that requested it.
          setStatusMessage("Magic sign-in link sent. Open it in this same browser.");
        }
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }

      router.push(nextPath);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="glass w-full max-w-[420px] p-5 sm:p-8">
      <div className="mb-7 flex flex-col items-center text-center">
        {/* Plain <img>: next/image adds an inline style attribute, which the
            production nonce CSP blocks. Asset is pre-sized at 2x. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/flagiq-lockup.png"
          alt="FlagIQ"
          width={76}
          height={88}
          fetchPriority="high"
          decoding="async"
          className="h-[88px] w-[76px]"
        />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">inventory.dev</h1>
        <p className="mt-1.5 max-w-72 text-[13px] leading-relaxed text-fg-muted">
          Invite-only FlagIQ developer inventory and encrypted secrets vault.
        </p>
      </div>

      {isInvite ? (
        <Callout tone="info" className="mb-4">
          First time here? Use a magic link to create your account. You can set a password after
          you join.
        </Callout>
      ) : null}

      <div className="segmented mb-6" role="tablist" aria-label="Sign-in method">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "password"}
          onClick={() => setMode("password")}
        >
          Email + Password
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "magic"}
          onClick={() => setMode("magic")}
        >
          Magic Link
        </button>
      </div>

      {/* method="post": if JS ever fails to hydrate, a native submit must not
          put the password in the URL (history, server logs). */}
      <form method="post" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="field-label">
            Work email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            required
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="dev@flagiq.org"
            className="field"
          />
        </div>

        {mode === "password" ? (
          <div>
            <label htmlFor="login-password" className="field-label">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field"
            />
          </div>
        ) : null}

        {error ? <Callout tone="danger">{error}</Callout> : null}
        {statusMessage ? <Callout tone="success">{statusMessage}</Callout> : null}

        <button type="submit" disabled={loading} className="btn btn-primary mt-2 h-11 w-full text-sm">
          {loading
            ? "Signing in..."
            : mode === "magic"
              ? "Send Magic Link"
              : "Sign In"}
        </button>
      </form>

      <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] font-medium text-fg-subtle">
        <Lock className="h-3 w-3" aria-hidden="true" />
        AES-256-GCM encrypted · every reveal is audited
      </p>
    </div>
  );
}
