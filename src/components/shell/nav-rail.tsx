"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CreditCard,
  FolderGit2,
  KeyRound,
  RefreshCw,
  ScrollText,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { OrgRole } from "@/types/database";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  isAdminOnly: boolean;
  /** Extra path prefixes that also count as this section. */
  alsoActiveOn?: string[];
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Projects", icon: FolderGit2, isAdminOnly: false, alsoActiveOn: ["/projects"] },
  { href: "/accounts", label: "Accounts", icon: KeyRound, isAdminOnly: false },
  { href: "/subscriptions", label: "Subscriptions", icon: CreditCard, isAdminOnly: false },
  { href: "/integrations", label: "Sync", icon: RefreshCw, isAdminOnly: true },
  { href: "/team", label: "Team", icon: Users, isAdminOnly: true },
  { href: "/audit", label: "Audit", icon: ScrollText, isAdminOnly: true },
];

function isActive(item: NavItem, pathname: string): boolean {
  if (item.href === "/") {
    return pathname === "/" || (item.alsoActiveOn ?? []).some((p) => pathname.startsWith(p));
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * Floating glass icon rail on the left (md and up); a bottom dock on phones.
 * Icons carry their name via aria-label; the tooltip is visual only.
 */
export function NavRail({ role }: { role: OrgRole }) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((item) => !item.isAdminOnly || role === "admin");

  return (
    <nav
      aria-label="Main navigation"
      className="glass-pill fixed z-30 flex gap-1.5 p-1.5 max-md:inset-x-3 max-md:bottom-3 max-md:justify-around md:left-5 md:top-1/2 md:-translate-y-1/2 md:flex-col"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-label={item.label}
            aria-current={active ? "page" : undefined}
            className="rail-link"
          >
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth={2} />
            <span aria-hidden="true" className="rail-tip max-md:hidden">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
