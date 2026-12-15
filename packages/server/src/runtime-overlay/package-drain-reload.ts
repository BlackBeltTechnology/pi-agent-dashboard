/**
 * Package drain reload: the `reloadSessions(skip)` the `PackageManagerWrapper`
 * calls ONCE when its queue drains after successful package jobs.
 *
 * Per target session (minus `skip`), in parallel (`Promise.allSettled`, so one
 * slow respawn never delays the rest):
 *   1. busy (`isReloadBusy`) or a forwarded reload armed → deferred to a
 *      `createDeferredReloader`, no dispatch, no feedback;
 *   2. else `dispatch(sid, { quietRefusal: true })`: `respawn`/`forwarded` =
 *      reloaded, a late `refused` = deferred silently, `error` = failed;
 *   3. a deferred session that never idles (10 min) or ends settles `failed`
 *      with exactly ONE terminal `/reload` `error` feedback.
 * `onSettled` carries `package_reload_settled` (deferred landing/timeout and
 * forwarded-deadline failures).
 *
 * See change: rework-addons-browse-tab (D4, tasks 3.2-3.3).
 */
import { isReloadArmed, isReloadBusy, type DispatchReloadOptions, type ReloadOutcome } from "../rpc-keeper/dispatch-reload.js";
import { createDeferredReloader, type DeferredOutcome } from "./deferred-reloader.js";

export interface PackageDrainReloadDeps {
  /** Every reloadable session id (connected ∪ registry). */
  targets(): string[];
  getSession(sessionId: string): { status: string; compacting?: boolean } | undefined;
  isSessionConnected(sessionId: string): boolean;
  dispatch(sessionId: string, opts: DispatchReloadOptions): Promise<ReloadOutcome>;
  emitCommandFeedback(sessionId: string, command: string, status: "completed" | "error", message?: string): void;
  onSettled(sessionId: string, outcome: DeferredOutcome): void;
  retryMs?: number;
  maxWaitMs?: number;
}

export interface DrainSummary {
  reloaded: number;
  deferred: number;
  failed: number;
}

export function createPackageDrainReload(deps: PackageDrainReloadDeps): (skip: ReadonlySet<string>) => Promise<DrainSummary> {
  const retryMs = deps.retryMs ?? 2_000;
  const maxWaitMs = deps.maxWaitMs ?? 10 * 60_000;

  /** A forwarded reload that later hits its deadline is a failure; success needs no event. */
  const dispatchOpts = (): DispatchReloadOptions => ({
    quietRefusal: true,
    onForwardedSettled: (sid, ok) => {
      if (!ok) deps.onSettled(sid, "failed");
    },
  });

  const busy = (sid: string): boolean => {
    const s = deps.getSession(sid);
    if (!s) return false;
    return isReloadBusy(s, deps.isSessionConnected(sid)) !== false || isReloadArmed(sid);
  };

  const reloader = createDeferredReloader({
    reload: (sid) => deps.dispatch(sid, dispatchOpts()),
    isBusy: busy,
    isGone: (sid) => deps.getSession(sid) === undefined,
    retryMs,
    maxWaitMs,
    onSettled: (sid, outcome) => deps.onSettled(sid, outcome),
    onGiveUp: (sid, reason) => {
      if (reason === "timeout") console.warn(`[package-queue] reload deferred timed out session=${sid}`);
      else console.warn(`[package-queue] reload deferred session ended session=${sid}`);
      deps.emitCommandFeedback(
        sid,
        "/reload",
        "error",
        reason === "timeout"
          ? "Package reload did not run: the session stayed busy for 10 minutes."
          : "Package reload did not run: the session ended.",
      );
    },
  });

  return async (skip) => {
    const summary: DrainSummary = { reloaded: 0, deferred: 0, failed: 0 };
    const defer = (sid: string) => {
      summary.deferred++;
      reloader.schedule(sid); // replaces any attempt pending from an earlier drain
    };
    const targets = deps.targets().filter((sid) => !skip.has(sid));
    await Promise.allSettled(
      targets.map(async (sid) => {
        if (busy(sid)) return defer(sid);
        try {
          const outcome = await deps.dispatch(sid, dispatchOpts());
          if (outcome === "respawn" || outcome === "forwarded") summary.reloaded++;
          else if (outcome === "refused") defer(sid);
          else summary.failed++;
        } catch (err) {
          console.warn(`[package-queue] drain reload failed session=${sid}: ${String(err)}`);
          summary.failed++;
        }
      }),
    );
    return summary;
  };
}
