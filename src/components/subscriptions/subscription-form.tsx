"use client";

import { useState } from "react";
import { createSubscriptionAction, updateSubscriptionAction } from "@/actions/subscriptions";
import { minorToMajorInput } from "@/lib/money";
import { providerLabel } from "@/lib/providers";
import type { BillingCycle, SubscriptionRecord, SubscriptionStatus } from "@/types/database";

type Currency = "NGN" | "USD" | "GBP" | "EUR";
const CURRENCIES: Currency[] = ["USD", "NGN", "GBP", "EUR"];

export interface SubscriptionFormInitial extends SubscriptionRecord {
  projects: Array<{ id: string }>;
}

interface SubscriptionFormProps {
  /** Present when editing; absent when creating. */
  initial?: SubscriptionFormInitial;
  accounts: Array<{ id: string; label: string; provider: string }>;
  projects: Array<{ id: string; name: string }>;
  onDone: () => void;
  onCancel: () => void;
}

const fieldClass = "field";
const labelClass = "field-label";

export function SubscriptionForm({ initial, accounts, projects, onDone, onCancel }: SubscriptionFormProps) {
  const isEditing = Boolean(initial);
  const [vendorName, setVendorName] = useState(initial?.vendor_name ?? "");
  const [planName, setPlanName] = useState(initial?.plan_name ?? "");
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(initial?.billing_cycle ?? "monthly");
  const [amountMajor, setAmountMajor] = useState(
    initial ? minorToMajorInput(initial.amount_minor) : "",
  );
  const [currency, setCurrency] = useState<Currency>(
    CURRENCIES.includes(initial?.currency as Currency) ? (initial?.currency as Currency) : "USD",
  );
  const [renewalDate, setRenewalDate] = useState(initial?.renewal_date ?? "");
  const [autoRenew, setAutoRenew] = useState(initial?.auto_renew ?? true);
  const [status, setStatus] = useState<SubscriptionStatus>(initial?.status ?? "active");
  const [accountId, setAccountId] = useState(initial?.account_id ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>(
    initial?.projects.map((p) => p.id) ?? [],
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    const payload = {
      vendorName,
      planName,
      billingCycle,
      amountMajor,
      currency,
      renewalDate,
      autoRenew,
      status,
      notes,
      accountId: accountId || null,
      projectIds: selectedProjectIds,
    };
    try {
      const res = initial
        ? await updateSubscriptionAction(initial.id, payload)
        : await createSubscriptionAction(payload);
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      onDone();
    } catch {
      setFormError("Could not save. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="sub-vendor" className={labelClass}>Vendor *</label>
          <input id="sub-vendor" required value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Supabase" className={fieldClass} />
        </div>
        <div>
          <label htmlFor="sub-plan" className={labelClass}>Plan *</label>
          <input id="sub-plan" required value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Pro" className={fieldClass} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="sub-currency" className={labelClass}>Currency</label>
          <select id="sub-currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className={fieldClass}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="sub-amount" className={labelClass}>Amount *</label>
          <input id="sub-amount" required inputMode="decimal" value={amountMajor} onChange={(e) => setAmountMajor(e.target.value)} placeholder="25.00" className={`${fieldClass} font-mono`} />
        </div>
        <div>
          <label htmlFor="sub-cycle" className={labelClass}>Billing cycle</label>
          <select id="sub-cycle" value={billingCycle} onChange={(e) => setBillingCycle(e.target.value as BillingCycle)} className={fieldClass}>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
            <option value="one_time">One-time</option>
            <option value="usage">Usage</option>
          </select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="sub-renewal" className={labelClass}>Renewal date</label>
          <input id="sub-renewal" type="date" value={renewalDate} onChange={(e) => setRenewalDate(e.target.value)} className={fieldClass} />
        </div>
        <div>
          <label htmlFor="sub-status" className={labelClass}>Status</label>
          <select id="sub-status" value={status} onChange={(e) => setStatus(e.target.value as SubscriptionStatus)} className={fieldClass}>
            <option value="active">Active</option>
            <option value="canceling">Canceling</option>
            <option value="canceled">Canceled</option>
          </select>
        </div>
        <div>
          <label htmlFor="sub-account" className={labelClass}>Billing account</label>
          <select id="sub-account" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={fieldClass}>
            <option value="">None</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{providerLabel(a.provider)} · {a.label}</option>
            ))}
          </select>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-fg">
        <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="accent-accent" />
        <span>Renews automatically</span>
      </label>

      {projects.length > 0 ? (
        <fieldset className="glass-tile p-3">
          <legend className="px-1 text-xs font-medium text-fg-muted">Projects using this subscription</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {projects.map((p) => (
              <label key={p.id} className="inline-flex items-center gap-1.5 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={selectedProjectIds.includes(p.id)}
                  onChange={(e) =>
                    setSelectedProjectIds((prev) =>
                      e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                    )
                  }
                  className="accent-accent"
                />
                <span>{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div>
        <label htmlFor="sub-notes" className={labelClass}>Notes</label>
        <textarea id="sub-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Card ending 4242, billed to ops@" className={fieldClass} />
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
          {isSubmitting ? "Saving…" : isEditing ? "Save changes" : "Add subscription"}
        </button>
      </div>
    </form>
  );
}
