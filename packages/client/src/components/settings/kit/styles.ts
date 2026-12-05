/** Shared class recipes for the settings kit. Design tokens only (`--bg-*`, `--text-*`, `--border-*`, `--severity-*`, `--accent-*`). */
export const CONTROL =
  "focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)] aria-[invalid=true]:border-[var(--severity-error-border)]";

export const BTN =
  "focus-ring inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-md text-[13px] font-semibold border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

/** At most one per page (style lock S8). */
export const BTN_PRIMARY =
  "focus-ring inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-md text-[13px] font-semibold bg-[var(--accent-solid)] text-white disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]";
