"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FlagIqMark } from "@/components/brand/flagiq-mark";

export function AcceptInviteCard({
  token,
  userEmail,
}: {
  token: string;
  userEmail: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleAccept() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to accept invite");
        return;
      }
      // New members joined via magic link and have no password yet.
      router.push("/account/password?welcome=1");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="glass w-full max-w-[440px] p-7">
      <FlagIqMark decorative className="mb-5 h-10 w-auto" />
      <h1 className="text-2xl font-semibold tracking-tight text-fg">Accept FlagIQ Invite</h1>
      <p className="mt-1 text-xs text-fg-muted">
        Invites are bound to your email address. Only signed-in invitees can join.
      </p>

      {userEmail ? (
        <div className="mt-5 space-y-4">
          <div className="glass-inset px-3 py-2 text-xs text-fg-muted">
            Signed in as <span className="font-medium text-fg">{userEmail}</span>
          </div>
          {error ? (
            <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            disabled={loading}
            onClick={handleAccept}
            className="btn btn-primary w-full"
          >
            {loading ? "Joining workspace..." : "Join FlagIQ Workspace"}
          </button>
        </div>
      ) : (
        <div className="mt-5">
          <Link
            href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
            className="btn btn-primary w-full"
          >
            Sign in to Accept Invite
          </Link>
        </div>
      )}
    </div>
  );
}
