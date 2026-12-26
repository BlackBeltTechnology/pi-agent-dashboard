/**
 * Shared parts of the notification center sections: heading + list, entry title line, neutral button.
 * Theme tokens only. See change: centralize-notification-center.
 */
import { type ReactNode, useId } from "react";

export const sectionHeading = "px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]";
export const entryBox = "flex w-full flex-col gap-0.5 rounded px-2 py-1.5";
/** Neutral control (Dismiss, Forget): no hue. */
const ACTION =
  "focus-ring shrink-0 rounded border border-[var(--border-secondary)] px-2 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40";

export const touchHeight = (mobile: boolean) => (mobile ? "min-h-[44px]" : "min-h-6");

export function CenterSection({ title, testId, extra, children }: { title: string; testId: string; extra?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section data-testid={testId} aria-labelledby={id}>
      <div className="flex items-center pr-2">
        <h2 id={id} className={`flex-1 ${sectionHeading}`}>
          {title}
        </h2>
        {extra}
      </div>
      <ul className="flex flex-col gap-1 px-2 pb-2">{children}</ul>
    </section>
  );
}

/** Bold name on the left, state or time on the right. */
export function EntryTitle({ name, side }: { name: string; side: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]" title={name}>
        {name}
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">{side}</span>
    </span>
  );
}

export function EntryAction({ label, name, mobile, disabled, testId, onClick }: { label: string; name: string; mobile: boolean; disabled?: boolean; testId: string; onClick: () => void }) {
  return (
    <button type="button" data-testid={testId} aria-label={name} disabled={disabled} onClick={onClick} className={`${ACTION} ${touchHeight(mobile)}`}>
      {label}
    </button>
  );
}
