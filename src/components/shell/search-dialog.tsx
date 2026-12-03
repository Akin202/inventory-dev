"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { ProviderLogo } from "@/components/ui/provider-logo";

export interface SearchableItem {
  id: string;
  kind: "project" | "account" | "subscription";
  title: string;
  subtitle: string;
  href: string;
  /** Account provider, shown as a logo in the result row. */
  provider?: string;
}

interface SearchDialogProps {
  open: boolean;
  onClose: () => void;
  items: SearchableItem[];
}

const DEFAULT_RESULTS = 12;
const MAX_RESULTS = 15;

export function SearchDialog({ open, onClose, items }: SearchDialogProps) {
  const [query, setQuery] = useState("");

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, DEFAULT_RESULTS);
    return items
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.kind.includes(q),
      )
      .slice(0, MAX_RESULTS);
  }, [query, items]);

  function handleClose() {
    setQuery("");
    onClose();
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      title="Quick Search"
      description="Jump to any project, linked account, or subscription."
    >
      <search>
        <input
          type="search"
          aria-label="Search registry"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by project, Supabase ref, account email, or vendor..."
          autoFocus
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="field"
        />
      </search>

      <ul className="glass-inset mt-3 max-h-72 divide-y divide-border overflow-y-auto">
        {filteredItems.length === 0 ? (
          <li className="px-3 py-6 text-center text-xs text-fg-muted">No matching records.</li>
        ) : (
          filteredItems.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <Link
                href={item.href}
                onClick={handleClose}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-white/70"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {item.provider ? <ProviderLogo provider={item.provider} size="md" /> : null}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-fg">{item.title}</div>
                    <div className="truncate text-xs text-fg-muted">{item.subtitle}</div>
                  </div>
                </div>
                <span className="chip shrink-0 uppercase">{item.kind}</span>
              </Link>
            </li>
          ))
        )}
      </ul>
    </ModalDialog>
  );
}
