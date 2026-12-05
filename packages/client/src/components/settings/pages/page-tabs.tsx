import { useLocation } from "wouter";

/**
 * Route-backed tab strip for a page with tabs (Library, Services). Each tab is a URL
 * (`/settings/<page>/<tab>`), so a tab survives a reload. Roles: tablist / tab.
 */
export function PageTabs({ label, tabs, active, basePath }: {
  label: string;
  tabs: { id: string; label: string; path?: string }[];
  active: string;
  basePath: string;
}) {
  const [, navigate] = useLocation();
  return (
    <div role="tablist" aria-label={label} data-testid="settings-page-tabs" className="mb-4 flex gap-1 border-b border-[var(--border-secondary)]">
      {tabs.map((tab) => {
        const on = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-testid={`settings-tab-${tab.id}`}
            onClick={() => navigate(tab.path ?? `${basePath}/${tab.id}`)}
            className={`focus-ring -mb-px min-h-[36px] rounded-t px-3 text-[13px] font-semibold border-b-2 ${on ? "border-[var(--accent-primary)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
