"use client";

import Link from "next/link";
import { KeyRound, LogOut, Search, ShieldCheck } from "lucide-react";
import { FlagIqMark } from "@/components/brand/flagiq-mark";
import type { OrgRole } from "@/types/database";

interface TopBarProps {
  orgName: string;
  userEmail: string;
  role: OrgRole;
  onOpenSearch: () => void;
  onSignOut: () => void;
}

/** Floating glass bar: brand, registry search, signed-in identity. */
export function TopBar({ orgName, userEmail, role, onOpenSearch, onSignOut }: TopBarProps) {
  return (
    <header className="sticky top-0 z-20 px-3 pt-3 md:pl-24 md:pr-5">
      <div className="glass-strong glass-pill mx-auto flex max-w-7xl items-center gap-3 py-1.5 pl-3 pr-1.5">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 rounded-full pr-2 text-fg"
          aria-label="inventory.dev home"
        >
          <FlagIqMark decorative className="h-7 w-auto" />
          <span className="text-[15px] font-semibold tracking-tight">inventory.dev</span>
        </Link>
        <span className="chip max-sm:hidden">{orgName}</span>

        <button
          type="button"
          onClick={onOpenSearch}
          className="btn btn-glass ml-auto h-9 min-w-0 justify-start gap-2 px-3.5 font-medium text-fg-muted sm:w-72 md:mx-auto"
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate max-sm:sr-only">Search registry</span>
          <kbd className="kbd ml-auto max-sm:hidden">⌘K</kbd>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="chip hidden h-9 gap-2 px-3 lg:inline-flex">
            <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
            <span className="max-w-48 truncate text-xs font-medium text-fg">{userEmail}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-fg">
              {role}
            </span>
          </div>
          <Link
            href="/account/password"
            aria-label="Set password"
            title="Set password"
            className="btn btn-glass btn-icon"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="btn btn-glass btn-icon"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
