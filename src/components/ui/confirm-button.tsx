"use client";

import { useEffect, useState, type ReactNode } from "react";

interface ConfirmButtonProps {
  /** Shown in the idle state (usually an icon). */
  children: ReactNode;
  /** Accessible name for the idle button, e.g. "Delete Vercel Pro". */
  label: string;
  confirmText?: string;
  onConfirm: () => Promise<void>;
  className?: string;
}

const CONFIRM_WINDOW_MS = 4000;

/**
 * Two-step destructive action: first click arms it, second click within a few
 * seconds runs it. No blocking browser dialog.
 */
export function ConfirmButton({
  children,
  label,
  confirmText = "Confirm delete",
  onConfirm,
  className = "btn btn-ghost btn-icon h-8 min-h-8 w-8 hover:!bg-danger-soft hover:!text-danger-fg",
}: ConfirmButtonProps) {
  const [isArmed, setIsArmed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!isArmed) return;
    const id = setTimeout(() => setIsArmed(false), CONFIRM_WINDOW_MS);
    return () => clearTimeout(id);
  }, [isArmed]);

  if (!isArmed) {
    return (
      <button type="button" aria-label={label} onClick={() => setIsArmed(true)} className={className}>
        {children}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={isBusy}
      onClick={async () => {
        setIsBusy(true);
        try {
          await onConfirm();
        } finally {
          setIsBusy(false);
          setIsArmed(false);
        }
      }}
      className="btn btn-danger btn-sm"
    >
      {isBusy ? "Deleting…" : confirmText}
    </button>
  );
}
