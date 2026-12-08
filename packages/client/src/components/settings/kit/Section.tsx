import type { ReactNode } from "react";
import { HelpTip } from "./HelpTip.js";

/**
 * A page section (style lock S3): small uppercase title + optional `?` (the old lead sentence) +
 * one bordered card whose children are separated by dividers. `actions` sit right of the title.
 * The section is a labelled region named by its title.
 * See change: redesign-settings-ux-and-onboarding.
 */
export function Section({ title, lead, help, actions, children, testId, flush }: {
  title: string;
  lead?: ReactNode;
  help?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
  flush?: boolean;
}) {
  const tip = help ?? lead;
  return (
    <section className="mb-6" data-testid={testId} aria-label={title}>
      <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{title}</h3>
        {tip && <HelpTip label={title}>{tip}</HelpTip>}
        <span className="flex-1" />
        {actions}
      </div>
      <div className={`flex flex-col divide-y divide-[var(--border-secondary)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] ${flush ? "" : "px-3"} [&>*]:py-2.5`}>
        {children}
      </div>
    </section>
  );
}
