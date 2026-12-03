"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Link2, Unlink } from "lucide-react";
import {
  linkSubscriptionToProjectAction,
  unlinkSubscriptionFromProjectAction,
} from "@/actions/subscriptions";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { formatMinorAmount } from "@/lib/money";
import { classifyRenewal } from "@/lib/renewals";
import type { OrgRole, SubscriptionRecord } from "@/types/database";

interface ProjectSubscriptionsPanelProps {
  projectId: string;
  role: OrgRole;
  subscriptions: SubscriptionRecord[];
  allSubscriptions: Array<Pick<SubscriptionRecord, "id" | "vendor_name" | "plan_name" | "status">>;
  today: string;
}

export function ProjectSubscriptionsPanel({
  projectId,
  role,
  subscriptions,
  allSubscriptions,
  today,
}: ProjectSubscriptionsPanelProps) {
  const router = useRouter();
  const isAdmin = role === "admin";
  const linkedIds = new Set(subscriptions.map((s) => s.id));
  const linkable = allSubscriptions.filter((s) => !linkedIds.has(s.id) && s.status !== "canceled");
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLinking, setIsLinking] = useState(false);

  async function handleLink() {
    if (!selectedId) return;
    setError(null);
    setIsLinking(true);
    try {
      const res = await linkSubscriptionToProjectAction({ projectId, subscriptionId: selectedId });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSelectedId("");
      router.refresh();
    } finally {
      setIsLinking(false);
    }
  }

  async function handleUnlink(subscriptionId: string) {
    setError(null);
    const res = await unlinkSubscriptionFromProjectAction({ projectId, subscriptionId });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {isAdmin ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="link-subscription" className="field-label">
              Link a subscription this project uses
            </label>
            <select
              id="link-subscription"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="field"
            >
              <option value="">{linkable.length === 0 ? "No other subscriptions to link" : "Choose a subscription…"}</option>
              {linkable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.vendor_name} · {s.plan_name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void handleLink()}
            disabled={!selectedId || isLinking}
            className="btn btn-primary"
          >
            <Link2 className="h-4 w-4" aria-hidden />
            <span>{isLinking ? "Linking…" : "Link"}</span>
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {error}
        </p>
      ) : null}

      {subscriptions.length === 0 ? (
        <div className="glass-inset border-dashed p-6 text-center text-xs text-fg-muted">
          No subscriptions linked to this project yet.{" "}
          {isAdmin ? "Pick one above, or add a new plan on the " : "Plans are managed on the "}
          <Link href="/subscriptions" className="text-accent-fg underline">
            Subscriptions
          </Link>{" "}
          page.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {subscriptions.map((sub) => {
            const renewal = sub.status === "canceled" ? "none" : classifyRenewal(sub.renewal_date, today);
            return (
              <div key={sub.id} className="glass-tile p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-fg">
                    {sub.vendor_name} · {sub.plan_name}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={sub.status === "active" ? "success" : "warning"}>{sub.status}</Badge>
                    {isAdmin ? (
                      <ConfirmButton
                        label={`Unlink ${sub.vendor_name} from this project`}
                        confirmText="Confirm unlink"
                        onConfirm={() => handleUnlink(sub.id)}
                      >
                        <Unlink className="h-3.5 w-3.5" aria-hidden />
                      </ConfirmButton>
                    ) : null}
                  </div>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
                  <span>
                    {formatMinorAmount(sub.amount_minor, sub.currency)} / {sub.billing_cycle}
                    {sub.renewal_date ? ` · renews ${sub.renewal_date}` : ""}
                  </span>
                  {renewal === "overdue" ? <Badge tone="danger">Overdue</Badge> : null}
                  {renewal === "due_soon" ? <Badge tone="warning">Due soon</Badge> : null}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
