/**
 * "Initialize" control for a directory / worktree row — hook-run only.
 *
 * Probes `GET /api/git/worktree/init-status` (or consumes the row's shared
 * probe) and renders a control when the row declares a hook AND either the gate
 * reports `needsInit` OR the hook is untrusted. The control labels itself by
 * reason (folder-action-bar spec):
 *   - `needsInit === true`                    → "Initialize"
 *   - `trusted === false` → "Review & trust" (`folders.bannerRetrustAction`;
 *     covers a changed OR never-trusted hook; granting trust clears the control
 *     without running an init when the gate is already satisfied)
 *
 * Execution feedback comes from the cwd-keyed `worktree-init-store` (shared with
 * auto-on-spawn + refresh): a friendly `WorktreeInitChip` (status + elapsed +
 * ghost last-line + opt-in log) replaces the old raw `<pre>` wall. Failure is
 * sticky + retryable; success flashes then collapses via the store.
 *
 * A click only starts the flow in `worktree-init-approval`; an untrusted hook's
 * prompt is rendered by `WorktreeInitPromptHost`, so it survives this control
 * unmounting. Fail-open: any probe error hides the control.
 *
 * See change: generalize-worktree-init-hook, distinguish-initialize-actions,
 * friendlier-worktree-init, fix-folder-card-pill-contrast (colour-free outlined
 * action: inherits the hosting banner's colour; no inner glyph),
 * worktree-init-confirm-over-ws.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchWorktreeInitStatus,
  type WorktreeInitStatus,
} from "../../lib/git/git-api.js";
import { initApproval, useApprovalNotice, useStatusRefetch } from "../../lib/git/worktree-init-approval.js";
import { useInitRun } from "../../lib/git/worktree-init-store.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { logRejection } from "../../lib/report-error.js";
import { WorktreeInitChip } from "./WorktreeInitChip.js";

/**
 * Whether the hook-runner button itself renders (ignoring live-run feedback).
 * Exported so the tier-0 `FolderActionBanner` can decide which rung applies
 * without duplicating the predicate. See change: add-folder-action-banner.
 */
function shouldShowWorktreeInitButton(status: WorktreeInitStatus | null): boolean {
  return !!status && status.hasHook === true && (status.trusted === false || status.needsInit === true);
}

interface Props {
  cwd: string;
  /**
   * Shared init-status from the row's single probe. When provided (including
   * `null` while the row's fetch is in flight), the row owns the probe and this
   * component does NOT self-fetch. When `undefined`, it self-probes (standalone
   * use). See change: distinguish-initialize-actions.
   */
  status?: WorktreeInitStatus | null;
  /** Row-provided refetch, invoked after a run flips the gate. */
  onStatusChange?: () => void;
}

export function WorktreeInitButton({ cwd, status: externalStatus, onStatusChange }: Props) {
  const [internalStatus, setInternalStatus] = useState<WorktreeInitStatus | null>(null);
  // The row owns the probe when it passes a `status` prop (even `null`).
  const rowOwnsProbe = externalStatus !== undefined;
  const status = rowOwnsProbe ? externalStatus : internalStatus;
  const notice = useApprovalNotice(cwd);
  const run = useInitRun(cwd);

  const refetch = useCallback(() => {
    if (onStatusChange) { onStatusChange(); return Promise.resolve(); }
    return fetchWorktreeInitStatus(cwd).then(setInternalStatus);
  }, [cwd, onStatusChange]);

  // A row that owns the probe registers its own re-read: it stays mounted when this control does not.
  useStatusRefetch(cwd, rowOwnsProbe ? undefined : refetch);

  // Lazy per-row probe — skipped when the row owns the shared probe.
  useEffect(() => {
    if (rowOwnsProbe) return;
    let alive = true;
    void fetchWorktreeInitStatus(cwd)
      .then((s) => { if (alive) setInternalStatus(s); })
      .catch(logRejection("WorktreeInitButton.fetchStatus"));
    return () => { alive = false; };
  }, [cwd, rowOwnsProbe]);

  // When a run reaches `done`, re-probe so the gate flips and the control hides.
  const wasDone = useRef(false);
  useEffect(() => {
    if (run?.phase === "done" && !wasDone.current) { wasDone.current = true; void refetch(); }
    if (!run || run.phase === "running") wasDone.current = false;
  }, [run, refetch]);

  const start = () => initApproval.start(cwd);

  // Show when init is needed, OR when a hook exists but isn't trusted yet.
  const showButton = shouldShowWorktreeInitButton(status);
  // Re-trust label: any untrusted hook must be reviewed & trusted before it can
  // run from a UI click, so the control frames itself as a trust review rather
  // than a plain "Initialize". See change: add-folder-action-banner.
  const reTrust = !!status && status.hasHook === true && status.trusted === false;
  const label = reTrust
    ? i18nT("folders.bannerRetrustAction", undefined, "Review & trust")
    : i18nT("folders.bannerInitAction", undefined, "Initialize");

  const noticeLine = notice && <p role="status" className="text-[12px] text-[var(--text-secondary)]">{notice}</p>;

  // Live run feedback takes over the row while a run is in flight / terminal.
  if (run) {
    return (
      <div className="flex flex-col gap-1">
        <WorktreeInitChip run={run} variant="manual" onRetry={run.phase === "failed" ? start : undefined} />
        {noticeLine}
      </div>
    );
  }

  if (!showButton) return null;

  return (
    <div className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); start(); }}
        data-testid="worktree-init-btn"
        className="focus-ring inline-flex items-center justify-center rounded border border-current px-2.5 py-1 text-[12px] font-semibold min-h-[44px] md:min-h-[32px] hover:bg-current/10"
        title={i18nT("common.initializeThisCheckoutRunItsDeclared", undefined, "Initialize this checkout (run its declared worktree-init hook)")}
      >
        {label}
      </button>

      {noticeLine}
    </div>
  );
}
