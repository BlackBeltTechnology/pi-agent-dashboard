/**
 * Deferred reloader: waits until a session is idle, then dispatches ONE
 * `/reload`, retrying a `"refused"`/`"error"` outcome (or a throw) while the
 * session stays busy, bounded by `maxWaitMs`. Extracted from
 * `extension-reload.ts` so the package drain reload shares it.
 *
 * - `schedule(sid)` checks busy BEFORE dispatching and replaces any pending
 *   attempt for that session (fresh deadline).
 * - `onSettled(sid, "reloaded" | "failed")` fires once per scheduled attempt.
 * - `onGiveUp(sid, "timeout" | "ended")` fires once when the attempt fails
 *   without a landed reload; the CALLER emits any terminal feedback (the
 *   deferral itself emits none).
 *
 * See change: rework-addons-browse-tab (task 1.1); electron-runtime-overlay-updates.
 */

const RETRY_OUTCOMES = new Set<unknown>(["refused", "error"]);

export type DeferredOutcome = "reloaded" | "failed";

export interface DeferredReloaderOptions {
  /** Dispatch `/reload`; a `"refused"`/`"error"` outcome (or a throw) is retried. */
  reload: (sessionId: string) => void | Promise<unknown>;
  /** Mid-turn / compacting → wait. Checked before every dispatch. */
  isBusy: (sessionId: string) => boolean;
  /** Session no longer exists → settle failed, no further dispatch. */
  isGone?: (sessionId: string) => boolean;
  retryMs: number;
  maxWaitMs: number;
  onSettled?: (sessionId: string, outcome: DeferredOutcome) => void;
  onGiveUp?: (sessionId: string, reason: "timeout" | "ended") => void;
}

export interface ScheduleOptions {
  /** First attempt delay (default `retryMs`). */
  delayMs?: number;
  /** Re-checked at each tick; false drops the attempt silently (superseded). */
  shouldRun?: () => boolean;
  /** Called when a dispatch lands (before `onSettled`). */
  onReloaded?: () => void;
}

export interface DeferredReloader {
  schedule(sessionId: string, opts?: ScheduleOptions): void;
  cancel(sessionId: string): void;
  /** Sessions with a pending attempt. */
  pending(): string[];
}

export function createDeferredReloader(opts: DeferredReloaderOptions): DeferredReloader {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Bumped by schedule/cancel so a stale in-flight attempt stops. */
  const gens = new Map<string, number>();

  const bump = (sid: string): number => {
    const g = (gens.get(sid) ?? 0) + 1;
    gens.set(sid, g);
    return g;
  };

  const clear = (sid: string) => {
    const t = timers.get(sid);
    if (t) clearTimeout(t);
    timers.delete(sid);
  };

  const settle = (sid: string, outcome: DeferredOutcome, reason?: "timeout" | "ended") => {
    if (reason) opts.onGiveUp?.(sid, reason);
    opts.onSettled?.(sid, outcome);
  };

  const arm = (sid: string, gen: number, delay: number, deadline: number, so: ScheduleOptions) => {
    const timer = setTimeout(() => {
      timers.delete(sid);
      if (gens.get(sid) !== gen) return;
      if (so.shouldRun && !so.shouldRun()) return;
      if (opts.isGone?.(sid)) return settle(sid, "failed", "ended");
      const retry = () => {
        if (gens.get(sid) !== gen) return;
        if (Date.now() + opts.retryMs <= deadline) arm(sid, gen, opts.retryMs, deadline, so);
        else settle(sid, "failed", "timeout");
      };
      if (opts.isBusy(sid)) return retry();
      Promise.resolve()
        .then(() => opts.reload(sid))
        .then((outcome) => {
          if (gens.get(sid) !== gen) return;
          if (RETRY_OUTCOMES.has(outcome)) return retry();
          so.onReloaded?.();
          settle(sid, "reloaded");
        })
        .catch((err: unknown) => {
          console.warn(`[runtime-overlay] deferred reload failed session=${sid}: ${String(err)}`);
          retry();
        });
    }, delay);
    timer.unref?.();
    timers.set(sid, timer);
  };

  return {
    schedule(sid, so = {}) {
      clear(sid);
      arm(sid, bump(sid), so.delayMs ?? opts.retryMs, Date.now() + opts.maxWaitMs, so);
    },
    cancel(sid) {
      clear(sid);
      bump(sid);
    },
    pending: () => [...timers.keys()],
  };
}
