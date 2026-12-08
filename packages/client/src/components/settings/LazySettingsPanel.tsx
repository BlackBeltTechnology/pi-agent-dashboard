/**
 * Settings panel behind a lazy boundary: `SettingsPanel.tsx` (+ the sections
 * only it reaches) is its own chunk, fetched the first time a settings view
 * opens — never on the cold landing. This module must NOT statically import
 * `SettingsPanel.js` (type-only is fine, it is erased).
 *
 * Loading → in-panel spinner; import failure → error state with a retry that
 * drops React.lazy's memoized rejection by minting a fresh lazy component.
 * Settings page-id / URL helpers live outside the panel module
 * (`lib/route-builders.ts`, `lib/mobile-depth.ts`) so the shell never needs it.
 *
 * See change: shrink-client-entry-lazy-islands.
 */
import { mdiAlertCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ComponentProps, lazy, Suspense, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ErrorBoundary } from "../primitives/ErrorBoundary.js";

type SettingsPanelProps = ComponentProps<typeof import("./SettingsPanel.js").SettingsPanel>;

const makeLazyPanel = () =>
  lazy(() => import("./SettingsPanel.js").then((m) => ({ default: m.SettingsPanel })));

// Module-level: a successful load is shared by every mount (one fetch per page).
let SettingsPanelImpl = makeLazyPanel();

export function LazySettingsPanel(props: SettingsPanelProps) {
  // Bumping `attempt` remounts the boundary; the retry handler swaps in a fresh lazy first.
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    SettingsPanelImpl = makeLazyPanel();
    setAttempt((n) => n + 1);
  };
  return (
    <ErrorBoundary
      key={attempt}
      fallback={
        <div role="alert" data-testid="settings-load-error" className="flex h-full items-center justify-center p-6">
          <div className="w-full max-w-[420px] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 text-center">
            <Icon path={mdiAlertCircleOutline} size={0.9} aria-hidden className="mx-auto text-[var(--severity-warning-fg)]" />
            <p className="mt-2 text-[13px] font-semibold text-[var(--text-primary)]">
              {i18nT("settings.loadFailed", undefined, "Couldn't load the settings panel.")}
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              {i18nT(
                "settings.loadFailedBody",
                undefined,
                "Its code did not finish downloading. Retry loads it again; your sessions keep running.",
              )}
            </p>
            <button
              type="button"
              onClick={retry}
              className="focus-ring mt-3 inline-flex min-h-[36px] items-center rounded-md bg-[var(--accent-solid)] px-3 text-[13px] font-semibold text-white hover:opacity-90"
            >
              {i18nT("common.retry", undefined, "Retry")}
            </button>
          </div>
        </div>
      }
    >
      <Suspense
        fallback={
          <div
            role="status"
            data-testid="settings-loading"
            className="flex h-full items-center justify-center text-sm text-[var(--text-tertiary)]"
          >
            {i18nT("settings.loading", undefined, "Loading settings…")}
          </div>
        }
      >
        <SettingsPanelImpl {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
