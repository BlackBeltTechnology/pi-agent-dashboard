/**
 * Shared lazy boundary for route views, overlays and previewers: `createLazyBoundary(load, opts)`
 * returns a component that renders the lazily-imported module inside an isolated
 * `ErrorBoundary` (retry card, `role="alert"`) + `Suspense` (content-shaped fallback). Mirrors
 * `LazySettingsPanel.tsx`: the lazy component lives in a module-level ref shared by every mount
 * (one fetch per page); Retry mints a fresh `React.lazy`, dropping its memoized rejection.
 *
 * The caller module must NOT statically import the lazy target (type-only is fine).
 * See change: lazy-load-route-views-and-previews.
 */
import { Skeleton } from "@blackbelt-technology/pi-dashboard-client-utils/Skeleton";
import { mdiAlertCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ComponentType, lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ErrorBoundary } from "./ErrorBoundary.js";

export interface LazyBoundaryOptions<P> {
  /** Suspense fallback; defaults to {@link RouteSkeleton}. */
  fallback?: ReactNode;
  /** Render the retry card as a fixed full-screen layer (for dialogs that mount outside the layout). */
  overlay?: boolean;
  /** Optional dismiss action shown next to Retry (e.g. closing a dialog whose chunk failed). */
  dismiss?: (props: P) => void;
}

function ChunkLoadErrorCard({ onRetry, onDismiss, overlay }: { onRetry: () => void; onDismiss?: () => void; overlay?: boolean }) {
  const retryRef = useRef<HTMLButtonElement>(null);
  // The overlay layer stands in for a dialog that never mounted: take focus so the keyboard user is not
  // left behind it, and let Escape dismiss like the dialog would.
  useEffect(() => {
    if (overlay) retryRef.current?.focus();
  }, [overlay]);
  return (
    <div
      role="alert"
      data-testid="lazy-chunk-error"
      onKeyDown={overlay && onDismiss ? (e) => e.key === "Escape" && onDismiss() : undefined}
      className={
        overlay
          ? "fixed inset-0 z-dialog flex items-center justify-center bg-black/40 p-6"
          : "flex h-full items-center justify-center bg-[var(--bg-primary)] p-6"
      }
    >
      <div className="w-full max-w-[420px] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 text-center">
        <Icon path={mdiAlertCircleOutline} size={0.9} aria-hidden className="mx-auto text-[var(--severity-warning-fg)]" />
        <p className="mt-2 text-[13px] font-semibold text-[var(--text-primary)]">
          {i18nT("lazy.loadFailed", undefined, "Couldn't load this view.")}
        </p>
        <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
          {i18nT(
            "lazy.loadFailedBody",
            undefined,
            "Its code did not finish downloading. Retry loads it again; your sessions keep running.",
          )}
        </p>
        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            ref={retryRef}
            type="button"
            data-testid="lazy-chunk-retry"
            onClick={onRetry}
            className="focus-ring inline-flex min-h-[36px] items-center rounded-md bg-[var(--accent-solid)] px-3 text-[13px] font-semibold text-white hover:opacity-90"
          >
            {i18nT("common.retry", undefined, "Retry")}
          </button>
          {/* Retry re-runs the same import URL, which a browser may answer from its failed-module cache; a
              page reload is the recovery that always works. */}
          <button
            type="button"
            data-testid="lazy-chunk-reload"
            onClick={() => window.location.reload()}
            className="focus-ring inline-flex min-h-[36px] items-center rounded-md border border-[var(--border-secondary)] px-3 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
          >
            {i18nT("status.reload", undefined, "Reload")}
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="focus-ring inline-flex min-h-[36px] items-center rounded-md border border-[var(--border-secondary)] px-3 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
            >
              {i18nT("common.close", undefined, "Close")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Content-shaped fallback for full-page route views (board / browser columns). */
export function RouteSkeleton() {
  return (
    <div role="status" data-testid="lazy-route-loading" className="flex h-full flex-col gap-4 bg-[var(--bg-primary)] p-5">
      <span className="sr-only">{i18nT("lazy.loading", undefined, "Loading…")}</span>
      <div className="border-b border-[var(--border-secondary)] pb-3">
        <Skeleton variant="text" className="w-48" />
      </div>
      <div className="grid flex-1 grid-cols-3 gap-4">
        {[0, 1, 2].map((col) => (
          <div
            key={col}
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3"
          >
            <Skeleton variant="text" className="w-28" />
            <Skeleton variant="card" count={2} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Content-shaped fallback for a pane / tab body (keeps surrounding chrome mounted). */
export function PaneSkeleton() {
  return (
    <div role="status" data-testid="lazy-preview-loading" className="flex h-full flex-col gap-3 bg-[var(--bg-primary)] p-5">
      <span className="sr-only">{i18nT("lazy.loading", undefined, "Loading…")}</span>
      <Skeleton variant="text" className="w-64" />
      <Skeleton variant="row" count={5} />
    </div>
  );
}

const lazyResets = new Set<() => void>();

/**
 * `React.lazy` that can recover from a failed import: `React.lazy` memoizes a rejection forever, so
 * the returned wrapper reads a module-level lazy that {@link resetFailedLazyChunks} swaps for a fresh
 * one — only when its load actually failed (a loaded chunk is never re-suspended).
 */
// biome-ignore lint/suspicious/noExplicitAny: same bound as `React.lazy` — the wrapper keeps the target's exact props type.
export function lazyWithRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>): T {
  let failed = false;
  const make = () =>
    lazy(() =>
      load().catch((err: unknown) => {
        failed = true;
        throw err;
      }),
    ) as unknown as ComponentType<Record<string, unknown>>;
  let Impl = make();
  lazyResets.add(() => {
    if (!failed) return;
    failed = false;
    Impl = make();
  });
  const LazyWithRetry = (props: Record<string, unknown>) => <Impl {...props} />;
  return LazyWithRetry as unknown as T;
}

/** Drop the memoized rejection of every {@link lazyWithRetry} component whose chunk failed to load. */
export function resetFailedLazyChunks(): void {
  for (const reset of lazyResets) reset();
}

/**
 * Error boundary scoped to a lazy surface (e.g. one editor tab body): a chunk-load failure renders the
 * retry card in place without unmounting siblings; Retry resets failed lazy chunks and remounts children.
 */
export function ChunkErrorBoundary({ children, overlay, onDismiss }: { children: ReactNode; overlay?: boolean; onDismiss?: () => void }) {
  // Bumping `attempt` remounts the boundary after the failed lazies were swapped for fresh ones.
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    resetFailedLazyChunks();
    setAttempt((n) => n + 1);
  };
  return (
    <ErrorBoundary key={attempt} fallbackForChunkErrors fallback={<ChunkLoadErrorCard onRetry={retry} overlay={overlay} onDismiss={onDismiss} />}>
      {children}
    </ErrorBoundary>
  );
}

export function createLazyBoundary<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  options: LazyBoundaryOptions<P> = {},
): ComponentType<P> {
  const { fallback, overlay, dismiss } = options;
  const Impl = lazyWithRetry(load);
  return function LazyBoundary(props: P) {
    return (
      <ChunkErrorBoundary overlay={overlay} onDismiss={dismiss ? () => dismiss(props) : undefined}>
        <Suspense fallback={fallback === undefined ? <RouteSkeleton /> : fallback}>
          <Impl {...props} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  };
}
