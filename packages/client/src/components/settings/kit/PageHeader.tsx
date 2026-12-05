import type { ReactNode } from "react";

/**
 * Page title + ONE plain sentence (style lock S9). A page-level primary action sits right of the
 * title. See change: redesign-settings-ux-and-onboarding.
 */
export function PageHeader({ title, description, actions, scopeNote, actionsRef }: {
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  scopeNote?: ReactNode;
  /** Host hook: pages portal their primary action into this element (see `PageActions`). */
  actionsRef?: (el: HTMLDivElement | null) => void;
}) {
  return (
    <header className="flex items-start gap-3 pb-4" data-testid="settings-page-header">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h2>
        <p data-testid="settings-page-description" className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{description}</p>
        {scopeNote && <div className="mt-2">{scopeNote}</div>}
      </div>
      <div ref={actionsRef} data-testid="settings-page-actions" className="flex shrink-0 items-center gap-2 empty:hidden">{actions}</div>
    </header>
  );
}
