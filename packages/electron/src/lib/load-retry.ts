/**
 * Bounded retry for a window's main-frame load. A remote server that is restarting
 * (or a network blip) makes `loadURL` fail with ERR_CONNECTION_*; without a retry the
 * window stays blank until the user closes it. Retries back off and stop after the
 * last delay, so a genuinely dead host does not spin forever.
 */

export const LOAD_RETRY_DELAYS_MS = [1_500, 3_000, 6_000, 12_000, 30_000] as const;
const ERR_ABORTED = -3; // navigation superseded / cancelled: not a failure

export interface LoadRetryDeps {
  load: () => void;
  isAlive: () => boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface LoadRetry {
  /** Feed Electron's `did-fail-load` args. Returns true when a retry was scheduled. */
  onFailLoad(errorCode: number, isMainFrame: boolean): boolean;
  /** A load finished: reset the backoff. */
  onLoaded(): void;
  dispose(): void;
}

export function createLoadRetry(deps: LoadRetryDeps): LoadRetry {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  let attempt = 0;
  let pending: unknown = null;
  return {
    onFailLoad(errorCode, isMainFrame) {
      if (!isMainFrame || errorCode === ERR_ABORTED || pending !== null) return false;
      const delay = LOAD_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) return false;
      attempt++;
      pending = setTimer(() => {
        pending = null;
        if (deps.isAlive()) deps.load();
      }, delay);
      return true;
    },
    onLoaded() {
      attempt = 0;
    },
    dispose() {
      if (pending !== null) clearTimer(pending);
      pending = null;
    },
  };
}
