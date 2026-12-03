"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { bootstrapWorkspaceAction } from "@/actions/team";
import { FlagIqMark } from "@/components/brand/flagiq-mark";

export function BootstrapWorkspaceCard({
  userEmail,
  canBootstrap,
}: {
  userEmail: string;
  canBootstrap: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleBootstrap() {
    setError(null);
    setLoading(true);
    try {
      const res = await bootstrapWorkspaceAction();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="glass w-full max-w-[440px] p-7">
        <FlagIqMark decorative className="mb-5 h-10 w-auto" />
        <h1 className="text-2xl font-semibold tracking-tight text-fg">
          {canBootstrap ? "Initialize FlagIQ Registry" : "Invite Required"}
        </h1>
        <p className="mt-1 text-xs text-fg-muted">
          Signed in as <span className="text-fg">{userEmail}</span>.
        </p>

        {canBootstrap ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-fg-muted">
              No organization exists yet. Create the FlagIQ workspace now to generate your
              AES-256-GCM encryption key and set your account as Admin.
            </p>
            {error ? (
              <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
                {error}
              </p>
            ) : null}
            <button
              type="button"
              disabled={loading}
              onClick={handleBootstrap}
              className="btn btn-primary w-full"
            >
              {loading ? "Initializing..." : "Create FlagIQ Workspace"}
            </button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-fg-muted">
            Your account does not belong to an organization yet. Ask a FlagIQ admin for an invite
            link to join.
          </p>
        )}
      </div>
    </main>
  );
}
