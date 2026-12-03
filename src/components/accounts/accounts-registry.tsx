"use client";

import Link from "next/link";
import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ExternalLink, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { deleteAccountAction } from "@/actions/accounts";
import { AccountForm } from "@/components/accounts/account-form";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderLogo } from "@/components/ui/provider-logo";
import { ACCOUNT_PROVIDERS, PROVIDER_META, providerLabel } from "@/lib/providers";
import { RevealLoginButton } from "@/components/accounts/reveal-login-button";
import type { AccountRecord, OrgRole } from "@/types/database";

interface AccountWithProjects extends AccountRecord {
  can_reveal: boolean;
  linkedProjects: Array<{
    id: string;
    name: string;
    slug: string;
    role_label: string;
  }>;
}


export function AccountsRegistry({
  accounts,
  role,
}: {
  accounts: AccountWithProjects[];
  role: OrgRole;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const [editing, setEditing] = useState<AccountWithProjects | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (providerFilter !== "all" && acc.provider !== providerFilter) return false;
      if (!q) return true;
      return (
        acc.label.toLowerCase().includes(q) ||
        providerLabel(acc.provider).toLowerCase().includes(q) ||
        acc.account_identifier.toLowerCase().includes(q) ||
        (acc.external_id ?? "").toLowerCase().includes(q) ||
        acc.linkedProjects.some((p) => p.name.toLowerCase().includes(q))
      );
    });
  }, [accounts, search, providerFilter]);

  // Only providers that have at least one account get a filter chip, in the canonical order.
  const providerCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const acc of accounts) counts.set(acc.provider, (counts.get(acc.provider) ?? 0) + 1);
    return ACCOUNT_PROVIDERS.filter((p) => counts.has(p)).map((p) => ({ provider: p, count: counts.get(p) ?? 0 }));
  }, [accounts]);

  function closeForm() {
    setModalOpen(false);
    setEditing(null);
  }

  function handleSaved() {
    closeForm();
    router.refresh();
  }

  async function handleDelete(acc: AccountWithProjects) {
    setErrorNote(null);
    const res = await deleteAccountAction(acc.id);
    if (!res.ok) {
      setErrorNote(`Could not delete ${acc.label}: ${res.error}`);
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Registry</p>
          <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Accounts</h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            See which GitHub, Supabase, Vercel, Paystack, Resend, Google Cloud, Gmail API, OpenAI, Anthropic and domain accounts own which projects.
          </p>
        </div>

        {role === "admin" ? (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="btn btn-primary"
          >
            <Plus className="h-4 w-4" />
            <span>Add Account</span>
          </button>
        ) : null}
      </div>

      {errorNote ? (
        <p role="alert" className="rounded-[14px] border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-fg">
          {errorNote}
        </p>
      ) : null}

      <search className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-fg-subtle" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search account email, handle, ID, or linked project..."
            aria-label="Search accounts"
            className="field rounded-full pl-10"
          />
        </div>

      </search>

      {providerCounts.length > 0 ? (
        <div role="group" aria-label="Filter by provider" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <FilterChip active={providerFilter === "all"} onClick={() => setProviderFilter("all")}>
            <span>All</span>
            <span className="tabular-nums text-fg-subtle">{accounts.length}</span>
          </FilterChip>
          {providerCounts.map(({ provider, count }) => (
            <FilterChip
              key={provider}
              active={providerFilter === provider}
              onClick={() => setProviderFilter(provider)}
            >
              <ProviderLogo provider={provider} size="sm" />
              <span>{PROVIDER_META[provider].label}</span>
              <span className="tabular-nums text-fg-subtle">{count}</span>
            </FilterChip>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {filtered.length === 0 ? (
          <div className="glass-inset col-span-full border-dashed p-10 text-center text-sm text-fg-muted">
            No matching accounts found.
          </div>
        ) : (
          filtered.map((acc) => (
            <article key={acc.id} className="glass space-y-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-3">
                  <ProviderLogo provider={acc.provider} size="lg" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                      {providerLabel(acc.provider)}
                    </p>
                    <h2 className="truncate text-base font-semibold text-fg">{acc.label}</h2>
                    <p className="mt-1 break-all font-mono text-xs text-fg-muted">{acc.account_identifier}</p>
                    {acc.external_id ? (
                      <p className="mt-0.5 break-all font-mono text-[11px] text-fg-subtle">
                        ID: {acc.external_id}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {acc.dashboard_url ? (
                    <a
                      href={acc.dashboard_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${acc.label} dashboard`}
                      className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                  {role === "admin" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditing(acc)}
                        aria-label={`Edit ${acc.label}`}
                        className="btn btn-ghost btn-icon h-8 min-h-8 w-8"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <ConfirmButton
                        label={`Delete ${acc.label}`}
                        onConfirm={() => handleDelete(acc)}
                        className="btn btn-ghost btn-icon h-8 min-h-8 w-8 hover:!bg-danger-soft hover:!text-danger-fg"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </ConfirmButton>
                    </>
                  ) : null}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
                  Connected Projects
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {acc.linkedProjects.length === 0 ? (
                    <span className="text-xs text-fg-subtle">Not linked to any project yet</span>
                  ) : (
                    acc.linkedProjects.map((proj) => (
                      <Link key={`${proj.id}-${proj.role_label}`} href={`/projects/${proj.slug}`}>
                        <Badge tone="neutral" className="hover:border-border-strong">
                          {proj.name} ({proj.role_label})
                        </Badge>
                      </Link>
                    ))
                  )}
                </div>
              </div>

              {acc.can_reveal ? (
                <div className="border-t border-border pt-2">
                  <RevealLoginButton accountId={acc.id} accountLabel={acc.label} />
                </div>
              ) : null}
            </article>
          ))
        )}
      </div>

      <ModalDialog
        open={modalOpen || editing !== null}
        onClose={closeForm}
        title={editing ? `Edit ${editing.label}` : "Add account"}
        description="A GitHub identity, Supabase org, Vercel team, Paystack business, Gmail API project, domain registrar or any tool login."
      >
        <AccountForm
          key={editing?.id ?? "new"}
          initial={editing ?? undefined}
          onDone={handleSaved}
          onCancel={closeForm}
        />
      </ModalDialog>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        "inline-flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1.5 pr-3 text-xs font-semibold transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        active
          ? "border-accent/30 bg-accent-soft text-accent-fg shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
          : "border-white/80 bg-white/60 text-fg-muted hover:border-border-strong hover:bg-white/80 hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}
