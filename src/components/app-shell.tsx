"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { NavRail } from "@/components/shell/nav-rail";
import { SearchDialog, type SearchableItem } from "@/components/shell/search-dialog";
import { TopBar } from "@/components/shell/top-bar";
import type { OrgRole } from "@/types/database";

export type { SearchableItem };

interface AppShellProps {
  orgName: string;
  userEmail: string;
  role: OrgRole;
  searchItems: SearchableItem[];
  children: React.ReactNode;
}

export function AppShell({ orgName, userEmail, role, searchItems, children }: AppShellProps) {
  const router = useRouter();
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleSignOut() {
    const supabase = createBrowserSupabaseClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="btn btn-glass sr-only z-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>

      <TopBar
        orgName={orgName}
        userEmail={userEmail}
        role={role}
        onOpenSearch={() => setIsSearchOpen(true)}
        onSignOut={handleSignOut}
      />
      <NavRail role={role} />

      <main
        id="main"
        className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-12 md:pl-28 md:pr-8 xl:pl-24"
      >
        {children}
      </main>

      <SearchDialog open={isSearchOpen} onClose={() => setIsSearchOpen(false)} items={searchItems} />
    </div>
  );
}
