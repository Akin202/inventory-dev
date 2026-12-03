"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { createInviteAction, revokeInviteAction, updateMemberRoleAction } from "@/actions/team";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import type { OrgInviteRecord, OrgRole, ProfileRecord } from "@/types/database";

export function TeamManager({
  members,
  invites,
  currentUserId,
}: {
  members: Array<{ id: string; user_id: string; role: OrgRole; created_at: string; profile: ProfileRecord }>;
  invites: OrgInviteRecord[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("developer");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorNote(null);
    setSubmitting(true);
    try {
      const res = await createInviteAction({ email, role });
      if (!res.ok) {
        setErrorNote(res.error);
        return;
      }
      setInviteUrl(res.data?.inviteUrl ?? null);
      setEmail("");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Access</p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Team & access</h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            Invite FlagIQ developers and manage Admin vs Developer permissions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setInviteUrl(null);
            setModalOpen(true);
          }}
          className="btn btn-primary"
        >
          <Plus className="h-4 w-4" />
          <span>Invite Developer</span>
        </button>
      </div>

      {errorNote ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {errorNote}
        </p>
      ) : null}

      <section className="glass divide-y divide-border/70">
        {members.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-fg">
                {m.profile.full_name ?? m.profile.email}
                {m.user_id === currentUserId ? " (you)" : ""}
              </div>
              <div className="text-xs text-fg-muted">{m.profile.email}</div>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label={`Role for ${m.profile.email}`}
                disabled={m.user_id === currentUserId}
                value={m.role}
                onChange={async (e) => {
                  setErrorNote(null);
                  const res = await updateMemberRoleAction(m.id, e.target.value as OrgRole);
                  if (!res.ok) setErrorNote(res.error);
                  router.refresh();
                }}
                className="field h-8 min-h-8 w-auto py-1 text-xs"
              >
                <option value="admin">admin</option>
                <option value="developer">developer</option>
              </select>
            </div>
          </div>
        ))}
      </section>

      {invites.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-fg">Pending Invites</h2>
          <div className="glass divide-y divide-border/70">
            {invites.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between px-4 py-3 text-xs">
                <div>
                  <span className="font-medium text-fg">{inv.email}</span>{" "}
                  <Badge tone="neutral">{inv.role}</Badge>
                </div>
                <ConfirmButton
                  label={`Revoke invite for ${inv.email}`}
                  confirmText="Confirm revoke"
                  onConfirm={async () => {
                    setErrorNote(null);
                    const res = await revokeInviteAction(inv.id);
                    if (!res.ok) setErrorNote(res.error);
                    router.refresh();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </ConfirmButton>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Invite Team Member"
        description="Generates a 7-day single-use invite link bound to the teammate's email."
      >
        {inviteUrl ? (
          <div className="space-y-4">
            <p className="text-xs text-fg-muted">
              Share this invite link privately with your teammate:
            </p>
            <div className="glass-inset flex items-center gap-2 p-2.5">
              <code className="flex-1 break-all font-mono text-xs text-success-fg">
                {inviteUrl}
              </code>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(inviteUrl)}
                aria-label="Copy invite link"
                className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInvite} className="space-y-4">
            <div>
              <label htmlFor="inv-email" className="field-label">
                Developer Email *
              </label>
              <input
                id="inv-email"
                type="email"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@flagiq.org"
                className="field"
              />
            </div>

            <div>
              <label htmlFor="inv-role" className="field-label">
                Role
              </label>
              <select
                id="inv-role"
                value={role}
                onChange={(e) => setRole(e.target.value as OrgRole)}
                className="field"
              >
                <option value="developer">Developer (assigned projects only)</option>
                <option value="admin">Admin (full org access)</option>
              </select>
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
                disabled={submitting}
                className="btn btn-primary"
              >
                {submitting ? "Creating..." : "Create Invite Link"}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
