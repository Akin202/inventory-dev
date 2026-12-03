import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";

type CalloutTone = "danger" | "success" | "warning" | "info";

const TONES: Record<CalloutTone, { className: string; icon: LucideIcon }> = {
  danger: { className: "border-danger/25 bg-danger-soft text-danger-fg", icon: XCircle },
  success: { className: "border-success/25 bg-success-soft text-success-fg", icon: CheckCircle2 },
  warning: { className: "border-warning/30 bg-warning-soft text-warning-fg", icon: AlertTriangle },
  info: { className: "border-white/80 bg-white/60 text-fg-muted", icon: Info },
};

interface CalloutProps {
  tone: CalloutTone;
  children: React.ReactNode;
  className?: string;
  /** Errors announce assertively (role="alert"); everything else politely. */
  live?: "alert" | "status" | "none";
}

export function Callout({ tone, children, className, live }: CalloutProps) {
  const { className: toneClass, icon: Icon } = TONES[tone];
  const resolvedLive = live ?? (tone === "danger" ? "alert" : "status");

  return (
    <div
      role={resolvedLive === "none" ? undefined : resolvedLive}
      className={clsx(
        "flex items-start gap-2 rounded-[14px] border px-3 py-2 text-xs font-medium leading-relaxed",
        toneClass,
        className,
      )}
    >
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
