/**
 * Background writer wait. `init`/`index` that meet a live lock held by a SHORT-lived writer retry with
 * backoff (250 ms doubling to a 4 s cap) inside a bound (default 30 s, `CODEGRAPH_LOCK_WAIT_MS`) instead
 * of failing. A LONG-lived holder (an MCP server owning the index) is never waited on. Bound expiry yields
 * a `busy` result (code `busy`, with the holder pid) and fires `onBusyTimeout` once — the caller records it.
 *
 * Waiting happens OUTSIDE the per-cwd writer lane: `attempt` is the only part that enters the lane, so a
 * foreground `sync` is never queued behind a sleeping wait. Foreground paths (reconcile, explore `sync`)
 * do not call this at all — they make one attempt.
 *
 * See change: codegraph-project-config-wizard (tasks 5.3, 5.4).
 */
import { inspectLock, type LockHolderKind, type LockState } from "./lock.js";
import type { DriverError, DriverResult } from "./types.js";

export const LOCK_WAIT_INITIAL_MS = 250;
export const LOCK_WAIT_CAP_MS = 4_000;
export const DEFAULT_LOCK_WAIT_MS = 30_000;

export interface WaitClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: WaitClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface BusyTimeoutInfo {
  cwd: string;
  pid?: number;
  holder?: LockHolderKind;
  mode?: string;
  waitedMs: number;
}

export interface WaitForWriterOptions {
  cwd: string;
  /** One writer attempt (enters the per-cwd lane). A `lock-held` error means retry; anything else is final. */
  attempt: () => Promise<DriverResult<void>>;
  inspect?: (cwd: string) => LockState;
  /** Total wait bound (default 30 s). 0 = one check, no waiting. */
  boundMs?: number;
  clock?: WaitClock;
  /** Called once when the bound expires with the holder still live. */
  onBusyTimeout?: (info: BusyTimeoutInfo) => void;
}

/** Bound from `CODEGRAPH_LOCK_WAIT_MS` (non-negative integer), else 30 s. */
export function lockWaitBoundMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.CODEGRAPH_LOCK_WAIT_MS?.trim();
  if (raw && /^\d+$/.test(raw)) return Number.parseInt(raw, 10);
  return DEFAULT_LOCK_WAIT_MS;
}

function busy(lock: Extract<LockState, { state: "live" }> | undefined, holder: LockHolderKind): DriverError {
  const who = lock?.pid !== undefined ? `pid ${lock.pid}${lock.mode ? `, ${lock.mode} mode` : ""}` : "another process";
  const reason =
    holder === "long-lived"
      ? `Another CodeGraph process (${who}) owns this index; it was not waited on.`
      : `CodeGraph is busy: another writer (${who}) still holds the index lock.`;
  return { kind: "error", code: "busy", reason, ...(lock?.pid !== undefined ? { pid: lock.pid } : {}), holder };
}

/** The bound expired with the holder still live: fire the record hook once and return `busy`. */
function expire(opts: WaitForWriterOptions, inspect: (cwd: string) => LockState, lock: LockState, waitedMs: number): DriverError {
  // lock-held with a clear check means the holder arrived after it: look again for its pid.
  const last = lock.state === "live" ? lock : inspect(opts.cwd);
  const live = last.state === "live" ? last : undefined;
  opts.onBusyTimeout?.({
    cwd: opts.cwd,
    ...(live?.pid !== undefined ? { pid: live.pid } : {}),
    holder: "short-lived",
    ...(live?.mode !== undefined ? { mode: live.mode } : {}),
    waitedMs,
  });
  return busy(live, "short-lived");
}

export async function waitForWriter(opts: WaitForWriterOptions): Promise<DriverResult<void>> {
  const inspect = opts.inspect ?? ((c: string) => inspectLock(c));
  const bound = opts.boundMs ?? lockWaitBoundMs();
  const clock = opts.clock ?? realClock;
  const start = clock.now();
  let delay = LOCK_WAIT_INITIAL_MS;
  for (;;) {
    const lock = inspect(opts.cwd);
    if (lock.state === "live" && lock.holder === "long-lived") return busy(lock, "long-lived");
    if (lock.state !== "live") {
      const r = await opts.attempt();
      if (!(r.kind === "error" && r.code === "lock-held")) return r; // lock-held → taken between check and spawn: keep waiting
    }
    const waited = clock.now() - start;
    if (bound - waited <= 0) return expire(opts, inspect, lock, waited);
    await clock.sleep(Math.min(delay, bound - waited));
    delay = Math.min(delay * 2, LOCK_WAIT_CAP_MS);
  }
}
