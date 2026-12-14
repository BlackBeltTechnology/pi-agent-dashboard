/**
 * Class tokens shared by the folder panel and the config wizard (one source: the accepted mockup's tokens).
 * Literal strings so Tailwind compiles them. See change: add-codegraph-code-plane; codegraph-project-config-wizard.
 */
export const BTN =
  "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
export const BTN_PRIMARY = "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium tint-action-blue disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
export const PILL = "inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-semibold whitespace-nowrap";
export const TONE = {
  ok: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  warn: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
  err: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]",
  info: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]",
  neutral: "border-[var(--severity-neutral-border)] bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)]",
} as const;
export const SEC = "px-4 py-3 border-b border-[var(--border-subtle)]";
export const SEC_H = "text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2";
