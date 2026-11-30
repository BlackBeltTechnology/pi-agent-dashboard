/** Small token-only chips shared by the SIM views. */
import type React from "react";

export type ChipTone = "neutral" | "success" | "warning" | "error" | "info";

const TONE: Record<ChipTone, string> = {
  neutral: "bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)] border-[var(--severity-neutral-border)]",
  success: "bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)] border-[var(--severity-success-border)]",
  warning: "bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border-[var(--severity-warning-border)]",
  error: "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] border-[var(--severity-error-border)]",
  info: "bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)] border-[var(--severity-info-border)]",
};

export function Chip({ tone = "neutral", children, testId, title }: { tone?: ChipTone; children: React.ReactNode; testId?: string; title?: string }): React.ReactElement {
  return (
    <span
      data-testid={testId}
      title={title}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] leading-4 whitespace-nowrap ${TONE[tone]}`}
    >
      {children}
    </span>
  );
}

export function resultTone(result: string): ChipTone {
  if (result === "fixed") return "success";
  if (result === "reduced") return "info";
  if (result === "missed") return "error";
  if (result === "inconclusive") return "warning";
  return "neutral";
}

export const BUTTON =
  "text-[12px] px-2.5 py-1 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40";
export const BUTTON_PRIMARY =
  "text-[12px] px-2.5 py-1 rounded border border-[var(--accent-primary)] text-[var(--accent-text)] bg-[var(--accent-soft)] hover:border-[var(--accent-primary-strong)] disabled:opacity-40";
export const INPUT =
  "text-[12px] bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]";
export const HEADING = "text-[11px] uppercase tracking-wide text-[var(--text-tertiary)] font-semibold";
