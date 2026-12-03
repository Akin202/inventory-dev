"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteSubscriptionAction } from "@/actions/subscriptions";
import { SubscriptionForm } from "@/components/subscriptions/subscription-form";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderBadge } from "@/components/ui/provider-logo";
import { formatMinorAmount, sumMonthlyBurnByCurrency } from "@/lib/money";
import { classifyRenewal } from "@/lib/renewals";
import type { OrgRole, SubscriptionRecord } from "@/types/database";

interface EnrichedSubscription extends SubscriptionRecord {
  account: { id: string; label: string; provider: string } | null;
  projects: Array<{ id: string; name: string; slug: string }>;
}

const CYCLE_LABEL: Record<string, string> = {
  monthly: "month",
  yearly: "year",
  one_time: "one-time",
  usage: "usage",
};

export function SubscriptionsLedger({
  subscriptions,
  accounts,
  projects,
  role,
  today,
}: {
  subscriptions: EnrichedSubscription[];
  accounts: Array<{ id: string; label: string; provider: string }>;
  projects: Array<{ id: string; name: string; slug: string }>;
  role: OrgRole;
  /** "YYYY-MM-DD" from the server so renewal badges match the dashboard. */
  today: string;
}) {
  const router = useRouter();
  const [isCreating, setIsCreating] = useState(false);
  const [editing, setEditing] = useState<EnrichedSubscription | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const isAdmin = role === "admin";
  const monthlyTotals = sumMonthlyBurnByCurrency(subscriptions);

  function closeForm() {
    setIsCreating(false);
    setEditing(null);
  }

  function handleSaved() {
    closeForm();
    router.refresh();
  }

  async function handleDelete(sub: EnrichedSubscription) {
    setRowError(null);
    const res = await deleteSubscriptionAction(sub.id);
    if (!res.ok) {
      setRowError(`Could not delete ${sub.vendor_name}: ${res.error}`);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Spend</p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Subscriptions</h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            What the agency pays for, when it renews, which account bills it, and which projects use it.
          </p>
        </div>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className="btn btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden />
            <span>Add subscription</span>
          </button>
        ) : null}
      </div>

      <section aria-label="Monthly recurring spend" className="flex flex-wrap gap-3">
        {Object.keys(monthlyTotals).length === 0 ? (
          <div className="glass-tile px-4 py-3 text-xs text-fg-muted">
            No active recurring subscriptions logged yet.
          </div>
        ) : (
          Object.entries(monthlyTotals).map(([curr, totalMinor]) => (
            <div key={curr} className="glass-tile px-4 py-3">
              <div className="text-xs text-fg-muted">Monthly spend ({curr})</div>
              <div className="mt-1 text-xl font-semibold text-fg">{formatMinorAmount(totalMinor, curr)}</div>
            </div>
          ))
        )}
      </section>

      {rowError ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {rowError}
        </p>
      ) : null}

      <div
        tabIndex={0}
        role="region"
        aria-label="Subscriptions table"
        className="glass table-wrapper responsive-stack"
      >
        <table>
          <thead>
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              <th className="px-4 py-3">Vendor & plan</th>
              <th className="px-4 py-3">Cost</th>
              <th className="px-4 py-3">Renewal</th>
              <th className="px-4 py-3">Billing account</th>
              <th className="px-4 py-3">Projects</th>
              <th className="px-4 py-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-sm">
            {subscriptions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-fg-muted">
                  No subscriptions recorded yet.
                  {isAdmin ? " Add the tools the agency pays for so renewals stop surprising anyone." : ""}
                </td>
              </tr>
            ) : (
              subscriptions.map((sub) => {
                const renewal = sub.status === "canceled" ? "none" : classifyRenewal(sub.renewal_date, today);
                return (
                  <tr key={sub.id} className="hover:bg-white/50">
                    <td data-label="Vendor" className="px-4 py-3">
                      <div className="font-medium text-fg">{sub.vendor_name}</div>
                      <div className="text-xs text-fg-muted">{sub.plan_name}</div>
                    </td>
                    <td data-label="Cost" className="px-4 py-3 font-mono text-xs text-fg">
                      {formatMinorAmount(sub.amount_minor, sub.currency)} / {CYCLE_LABEL[sub.billing_cycle] ?? sub.billing_cycle}
                    </td>
                    <td data-label="Renewal" className="px-4 py-3 text-xs text-fg-muted">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {sub.renewal_date ?? "Not set"}
                        {renewal === "overdue" ? <Badge tone="danger">Overdue</Badge> : null}
                        {renewal === "due_soon" ? <Badge tone="warning">Due soon</Badge> : null}
                      </span>
                    </td>
                    <td data-label="Account" className="px-4 py-3 text-xs text-fg-muted">
                      {sub.account ? (
                        <ProviderBadge provider={sub.account.provider}>{sub.account.label}</ProviderBadge>
                      ) : (
                        "Unlinked"
                      )}
                    </td>
                    <td data-label="Projects" className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {sub.projects.length === 0 ? (
                          <span className="text-xs text-fg-muted">None</span>
                        ) : (
                          sub.projects.map((p) => (
                            <Link key={p.id} href={`/projects/${p.slug}`}>
                              <Badge tone="neutral">{p.name}</Badge>
                            </Link>
                          ))
                        )}
                      </div>
                    </td>
                    <td data-label="Status" className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Badge tone={sub.status === "active" ? "success" : "warning"}>{sub.status}</Badge>
                        {isAdmin ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditing(sub)}
                              aria-label={`Edit ${sub.vendor_name} ${sub.plan_name}`}
                              className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            <ConfirmButton
                              label={`Delete ${sub.vendor_name} ${sub.plan_name}`}
                              onConfirm={() => handleDelete(sub)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </ConfirmButton>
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
        open={isCreating || editing !== null}
        onClose={closeForm}
        title={editing ? `Edit ${editing.vendor_name}` : "Add subscription"}
        description="Amounts are stored in minor units (kobo/cents) so totals never drift."
      >
        <SubscriptionForm
          key={editing?.id ?? "new"}
          initial={editing ?? undefined}
          accounts={accounts}
          projects={projects}
          onDone={handleSaved}
          onCancel={closeForm}
        />
      </ModalDialog>
    </div>
  );
}
