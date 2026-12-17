/**
 * The Add-ons queue strip: one 28 px `role="status"` line at the bottom of the Add-ons page of
 * Settings and Folder settings, a flex child that takes its own space (the content above shrinks).
 * Renders from `packageQueue` state only (`run` + `reloadOffer`), so it survives reconnects.
 * Absent (no space) while no run is open. Marks the notification stack's `stripShown` so the
 * docked `pkg-run` line is skipped while this strip shows the same run.
 *
 * See change: addons-queue-strip-and-result-banners (D7).
 */
import type { RunSummary } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { mdiAlertCircleOutline, mdiCheck, mdiClose, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useSyncExternalStore } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ADDONS_SET_TAB_EVENT } from "../../lib/package/installed-list-helpers.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { lastFailure, reloadQuestion, runningLine, tabForFailure } from "../../lib/package/run-view.js";
import { notificationStack } from "../../lib/state/notification-stack.js";

const LINK =
  "focus-ring shrink-0 rounded px-1 font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-80";
const ICON_BTN =
  "focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]";

/** Left text of the strip: the running line, or "N done" once the run ended with an offer. */
function baseText(run: RunSummary, running: boolean, offerOpen: boolean): string {
  if (running) return runningLine(run);
  return offerOpen ? i18nT("packages.run.doneCount", { count: run.succeeded }, `${run.succeeded} done`) : "";
}

/** "N failed · Show": error tone; Show opens the tab holding the newest failed row. */
function FailedPart({ run, sep }: { run: RunSummary; sep: string }) {
  const failure = lastFailure(run);
  const showFailed = () => {
    if (!failure) return;
    window.dispatchEvent(new CustomEvent(ADDONS_SET_TAB_EVENT, { detail: tabForFailure(failure.action) }));
  };
  return (
    <span className="flex shrink-0 items-center gap-1 text-[var(--severity-error-fg)]" data-testid="addons-queue-strip-failed">
      {sep}
      {i18nT("packages.run.failedCount", { count: run.failedCount }, `${run.failedCount} failed`)}
      <span aria-hidden> · </span>
      <button type="button" className={LINK} onClick={showFailed} data-testid="addons-queue-strip-show">
        {i18nT("packages.run.show", undefined, "Show")}
      </button>
    </span>
  );
}

export function AddonsQueueStrip() {
  useSyncExternalStore(
    (cb) => packageQueue.subscribe(cb),
    () => packageQueue.version,
  );
  const { run, reloadOffer } = packageQueue.getView();

  const running = run?.phase === "running";
  const offerOpen = run?.phase === "ended" && reloadOffer !== null;
  const visible = !!run && (running || offerOpen || run.failedCount > 0);

  useEffect(() => {
    notificationStack.setStripShown(visible);
    return () => notificationStack.setStripShown(false);
  }, [visible]);

  if (!run || !visible) return null;

  const base = baseText(run, running, offerOpen);
  const hasFailures = run.failedCount > 0;
  const icon = running ? mdiLoading : hasFailures && !offerOpen ? mdiAlertCircleOutline : mdiCheck;
  const dismissLabel = offerOpen ? i18nT("packages.run.dontReload", undefined, "Don't reload") : i18nT("common.dismiss", undefined, "Dismiss");

  return (
    <div
      role="status"
      data-testid="addons-queue-strip"
      style={{ height: 28 }}
      className="flex shrink-0 items-center gap-2 border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 text-xs text-[var(--text-secondary)]"
    >
      <Icon path={icon} size={0.5} spin={running} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={base || undefined}>
        {base}
      </span>
      {hasFailures && <FailedPart run={run} sep={base ? " · " : ""} />}
      {offerOpen && (
        <>
          <span className="shrink-0"> · {reloadQuestion()}</span>
          <button type="button" className={LINK} data-testid="addons-queue-strip-reload" onClick={() => void packageQueue.answerRun(true)}>
            {i18nT("packages.run.reload", undefined, "Reload")}
          </button>
        </>
      )}
      {run.phase === "ended" && (
        <button
          type="button"
          className={ICON_BTN}
          data-testid="addons-queue-strip-dismiss"
          aria-label={dismissLabel}
          onClick={() => void packageQueue.answerRun(false)}
        >
          <Icon path={mdiClose} size={0.5} aria-hidden />
        </button>
      )}
    </div>
  );
}
