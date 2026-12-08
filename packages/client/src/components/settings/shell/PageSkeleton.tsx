import { t as i18nT } from "../../../lib/i18n/i18n.js";
/** Skeleton of a page's sections while its data loads (never a full-panel "Loading settings…"). */
export function PageSkeleton() {
  const bar = "rounded bg-[var(--bg-tertiary)] motion-safe:animate-pulse";
  return (
    <div data-testid="settings-page-skeleton" role="status" aria-busy="true" aria-label={i18nT("settings.pageSkeleton.loading", undefined, "Loading")}>
      {[0, 1].map((s) => (
        <div key={s} className="mb-6">
          <div className={`mb-2 h-4 w-32 ${bar}`} />
          <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3">
            {[0, 1, 2].map((r) => (
              <div key={r} className="flex min-h-[44px] items-center justify-between gap-3 border-b border-[var(--border-secondary)] last:border-b-0">
                <div className={`h-3 w-40 ${bar}`} />
                <div className={`h-6 w-24 ${bar}`} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
