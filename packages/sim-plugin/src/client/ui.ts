/** Shared class strings of the SIM views (theme tokens only). */
const BTN_BASE = "focus-ring inline-flex items-center gap-1.5 px-3 rounded-md text-[13px] font-semibold disabled:cursor-not-allowed";
export const BUTTON = `${BTN_BASE} min-h-[32px] border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:text-[var(--text-tertiary)]`;
export const BUTTON_PRIMARY = `${BTN_BASE} min-h-[36px] bg-[var(--accent-solid)] text-white disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]`;
export const ICON_BUTTON = "focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]";
export const LINK_BUTTON =
  "focus-ring min-h-[44px] rounded-md px-2 text-[12px] text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:bg-[var(--bg-hover)] sm:min-h-[32px]";
export const INPUT = "focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]";
export const HEADING = "text-[13px] font-semibold text-[var(--text-primary)]";
export const CARD = "grid grid-cols-[minmax(0,1fr)] gap-3 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3";
