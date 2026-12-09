/**
 * Folder settings behind a lazy boundary, like `LazySettingsPanel`: `DirectorySettings.tsx` reaches the
 * shared settings shell (registry, rail, search, Agent instructions), so it is its own chunk, fetched the
 * first time Folder settings opens — never on the cold landing. This module must NOT statically import
 * `DirectorySettings.js` (type-only is fine). Import failure → error state with a retry.
 * See change: redesign-settings-ux-and-onboarding (mdi-chunk-size entry cap).
 */
import { type ComponentProps, lazy, Suspense, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ErrorBoundary } from "../primitives/ErrorBoundary.js";

type DirectorySettingsProps = ComponentProps<typeof import("./DirectorySettings.js").DirectorySettings>;

const makeLazy = () => lazy(() => import("./DirectorySettings.js").then((m) => ({ default: m.DirectorySettings })));
let Impl = makeLazy();

export function LazyDirectorySettings(props: DirectorySettingsProps) {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    Impl = makeLazy();
    setAttempt((n) => n + 1);
  };
  return (
    <ErrorBoundary
      key={attempt}
      fallback={
        <div role="alert" data-testid="folder-settings-load-error" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-[var(--text-secondary)]">
          <span>{i18nT("settings.loadFailed", undefined, "Couldn't load the settings panel.")}</span>
          <button type="button" onClick={retry} className="rounded border border-[var(--border-primary)] px-3 py-1 text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]">
            {i18nT("common.retry", undefined, "Retry")}
          </button>
        </div>
      }
    >
      <Suspense
        fallback={
          <div role="status" data-testid="folder-settings-loading" className="flex h-full items-center justify-center text-sm text-[var(--text-tertiary)]">
            {i18nT("settings.loading", undefined, "Loading settings…")}
          </div>
        }
      >
        <Impl {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
