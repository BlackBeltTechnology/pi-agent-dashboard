import type { ReactNode } from "react";
import { HelpTip } from "./HelpTip.js";

/**
 * Page title + ONE plain sentence (style lock S9). A page-level primary action sits right of the
 * title. `descriptionHelp` is the "?" after that sentence — the page-level place for context that
 * would otherwise become a standalone banner.
 * See change: redesign-settings-ux-and-onboarding.
 */
export function PageHeader({ title, description, descriptionHelp, actions, scopeNote, actionsRef }: {
  title: string;
  description: ReactNode;
  descriptionHelp?: ReactNode;
  actions?: ReactNode;
  scopeNote?: ReactNode;
  /** Host hook: pages portal their primary action into this element (see `PageActions`). */
  actionsRef?: (el: HTMLDivElement | null) => void;
}) {
  return (
    <header className="flex flex-wrap items-start gap-x-3 gap-y-2 pb-4" data-testid="settings-page-header">
      <div className="min-w-[12rem] flex-1">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h2>
        <p data-testid="settings-page-description" className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
          {description}
          {descriptionHelp && (
            <span className="ml-1 align-middle"><HelpTip label={title}>{descriptionHelp}</HelpTip></span>
          )}
        </p>
        {scopeNote && <div className="mt-2">{scopeNote}</div>}
      </div>
      <div ref={actionsRef} data-testid="settings-page-actions" className="flex shrink-0 items-center gap-2 empty:hidden">{actions}</div>
    </header>
  );
}
