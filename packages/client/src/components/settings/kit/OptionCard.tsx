import { Icon } from "@mdi/react";
import type { ReactNode } from "react";

/**
 * Choice card (presets, providers, setup) (S7): title + ONE summary line; the "what changes" list
 * shows only on the selected card, in plain words (config keys go in a HelpTip). A radio named by
 * its title and described by its summary.
 */
export function OptionCard({ selected, icon, title, summary, badge, details, onSelect, testId }: {
  selected: boolean;
  icon?: string;
  title: string;
  summary: ReactNode;
  badge?: ReactNode;
  details?: ReactNode;
  onSelect?: () => void;
  testId?: string;
}) {
  const summaryId = `${testId ?? title.replace(/\W+/g, "-")}-summary`;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-describedby={summaryId}
      onClick={onSelect}
      data-testid={testId}
      className={`focus-ring w-full rounded-lg border p-3 text-left transition-colors ${selected ? "border-[var(--accent-primary)] bg-[var(--bg-tertiary)]" : "border-[var(--border-secondary)] bg-[var(--bg-secondary)] hover:border-[var(--border-primary)]"}`}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[var(--accent-primary)]" : "border-[var(--border-strong)]"}`}>
          {selected && <span className="size-2 rounded-full bg-[var(--accent-primary)]" />}
        </span>
        {icon && <Icon path={icon} size={0.7} aria-hidden className="text-[var(--text-secondary)]" />}
        <span className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</span>
        {badge}
      </div>
      <div id={summaryId} className="mt-0.5 pl-6 text-[12px] text-[var(--text-secondary)]">{summary}</div>
      {selected && details && <div className="mt-2 pl-6 text-[12px] text-[var(--text-primary)]">{details}</div>}
    </button>
  );
}
