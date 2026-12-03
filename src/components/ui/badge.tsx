import clsx from "clsx";

type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-white/80 bg-white/60 text-fg-muted",
  accent: "border-accent/20 bg-accent-soft text-accent-fg",
  success: "border-success/20 bg-success-soft text-success-fg",
  warning: "border-warning/25 bg-warning-soft text-warning-fg",
  danger: "border-danger/20 bg-danger-soft text-danger-fg",
};

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
