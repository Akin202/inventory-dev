import { CreditCard, FolderGit2, KeyRound, Link2, type LucideIcon } from "lucide-react";

interface RegistryStatsProps {
  projectsCount: number;
  accountsCount: number;
  envVarsCount: number;
  subscriptionsCount: number;
}

interface Stat {
  label: string;
  value: number;
  icon: LucideIcon;
}

/**
 * Bento summary: the vault total (what this tool protects) leads at hero
 * scale; the three supporting counts sit beside it.
 */
export function RegistryStats({
  projectsCount,
  accountsCount,
  envVarsCount,
  subscriptionsCount,
}: RegistryStatsProps) {
  const supporting: Stat[] = [
    { label: "Projects", value: projectsCount, icon: FolderGit2 },
    { label: "Linked accounts", value: accountsCount, icon: Link2 },
    { label: "Subscriptions", value: subscriptionsCount, icon: CreditCard },
  ];

  return (
    <section aria-label="Registry summary" className="grid grid-cols-3 gap-3 lg:grid-cols-5">
      <div className="glass relative col-span-3 overflow-hidden p-6 lg:col-span-2">
        <div
          aria-hidden="true"
          className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent/25 blur-3xl"
        />
        <div className="relative flex h-full flex-col justify-between gap-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent-fg">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Encrypted env keys
          </div>
          <div>
            <div className="text-6xl font-semibold leading-none tracking-tighter text-fg tabular-nums">
              {envVarsCount}
            </div>
            <p className="mt-2 text-xs text-fg-muted">
              AES-256-GCM, per-org wrapped keys. Every reveal writes an audit row first.
            </p>
          </div>
        </div>
      </div>

      {supporting.map(({ label, value, icon: Icon }) => (
        <div key={label} className="glass flex min-w-0 flex-col justify-between gap-4 p-3.5 sm:gap-5 sm:p-5">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-white/80 text-fg-muted shadow-sm">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="text-2xl font-semibold leading-none tracking-tight text-fg tabular-nums sm:text-3xl">
              {value}
            </div>
            <div className="mt-1.5 truncate text-[11px] font-medium text-fg-muted sm:text-xs">{label}</div>
          </div>
        </div>
      ))}
    </section>
  );
}
