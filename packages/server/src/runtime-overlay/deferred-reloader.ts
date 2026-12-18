/**
 * The single per-session reload queue (design D5). Every dashboard reload
 * trigger that meets a busy session lands here, through `dispatchReload`.
 *
 * - One entry per session; later requests MERGE into it (no feedback) and
 *   share its bound. Kinds `reload` and `swap`; a swap absorbs a pending
 *   reload (the swap wins).
 * - One `deferred` notice when an entry is created (`onDeferred`), one
 *   terminal per entry; every merged requester observes that terminal through
 *   its `onTerminal` listener.
 * - Re-checks `busyReasons` every `retryMs` (2 s). Idle → fires ONCE:
 *     `done`     → terminal ok;
 *     `error`    → terminal failure (the fire path emitted the feedback); no retry;
 *     `busy`     → delivery-time race: back to waiting, no feedback;
 *     `inflight` → forwarded; the entry lives until `settle(sid, ok|"busy")`.
 * - Busy at the bound (`maxWaitMs`, 10 min from the FIRST enqueue) or ended
 *   (closed / removed / pi exited — never a bridge-disconnect `ended` stamp)
 *   → `onDrop` emits the one terminal `error`.
 *
 * In-memory by design: a server restart drops waiting entries (documented).
 *
 * See change: fix-reload-during-run (supersedes the retrying reloader of
 * rework-addons-browse-tab / electron-runtime-overlay-updates).
 */

export type ReloadQueueKind = "reload" | "swap";

/** What one fire attempt did. */
export type ReloadFireResult = "done" | "error" | "busy" | "inflight";

export type ReloadDropReason = "timeout" | "ended";

export interface ReloadQueueOptions<C> {
  /** Non-empty ⇒ busy (re-checked every tick). */
  busyReasons(sessionId: string, ctx: C): string[];
  /** Closed / removed / pi exited. A bridge disconnect is NOT an end. */
  isEnded(sessionId: string, ctx: C): boolean;
  /** Deliver the reload (or swap) now; never throws by contract (a throw counts as `error`). */
  fire(sessionId: string, kind: ReloadQueueKind, ctx: C): Promise<ReloadFireResult>;
  /** Emit the single non-terminal `deferred` notice for a NEW entry. */
  onDeferred(sessionId: string, reasons: string[], ctx: C): void;
  /** Emit the single terminal `error` for a dropped entry. */
  onDrop(sessionId: string, reason: ReloadDropReason, ctx: C): void;
  retryMs?: number;
  maxWaitMs?: number;
  now?: () => number;
}

export interface EnqueueOptions<C> {
  kind?: ReloadQueueKind;
  ctx: C;
  /** Fired once with the entry's terminal (`true` = completed). */
  onTerminal?: (ok: boolean) => void;
  /** Re-queue after a delivery-time `busy`: no `deferred` notice. */
  silent?: boolean;
}

export interface ReloadQueue<C> {
  /** `deferred` = new entry; `merged` = joined an existing one. */
  enqueue(sessionId: string, opts: EnqueueOptions<C>): "deferred" | "merged";
  has(sessionId: string): boolean;
  /** Entry kind, if queued. */
  kindOf(sessionId: string): ReloadQueueKind | undefined;
  /** Terminal of an `inflight` entry's forwarded reload; `"busy"` re-queues it silently. */
  settle(sessionId: string, result: boolean | "busy"): void;
  /** Sessions with an entry. */
  pending(): string[];
  /** Test-only: drop everything without feedback. */
  _reset(): void;
}

interface Entry<C> {
  kind: ReloadQueueKind;
  ctx: C;
  firstAt: number;
  state: "waiting" | "firing" | "inflight";
  listeners: Array<(ok: boolean) => void>;
  timer?: ReturnType<typeof setTimeout>;
}

export function createReloadQueue<C>(opts: ReloadQueueOptions<C>): ReloadQueue<C> {
  const retryMs = opts.retryMs ?? 2_000;
  const maxWaitMs = opts.maxWaitMs ?? 10 * 60_000;
  const now = opts.now ?? (() => Date.now());
  const entries = new Map<string, Entry<C>>();

  const finish = (sid: string, e: Entry<C>, ok: boolean) => {
    if (entries.get(sid) !== e) return;
    if (e.timer) clearTimeout(e.timer);
    entries.delete(sid);
    for (const l of e.listeners) {
      try {
        l(ok);
      } catch (err) {
        console.warn(`[reload-queue] terminal listener failed session=${sid}: ${String(err)}`);
      }
    }
  };

  const arm = (sid: string, e: Entry<C>) => {
    if (e.timer) clearTimeout(e.timer);
    e.state = "waiting";
    e.timer = setTimeout(() => tick(sid, e), retryMs);
    e.timer.unref?.();
  };

  const tick = (sid: string, e: Entry<C>) => {
    e.timer = undefined;
    if (entries.get(sid) !== e || e.state !== "waiting") return;
    if (opts.isEnded(sid, e.ctx)) {
      console.warn(`[reload-queue] session=${sid} ended while its ${e.kind} waited → dropped`);
      opts.onDrop(sid, "ended", e.ctx);
      return finish(sid, e, false);
    }
    if (now() - e.firstAt >= maxWaitMs) {
      console.warn(`[reload-queue] session=${sid} stayed busy for ${Math.round(maxWaitMs / 1000)} s → ${e.kind} dropped`);
      opts.onDrop(sid, "timeout", e.ctx);
      return finish(sid, e, false);
    }
    if (opts.busyReasons(sid, e.ctx).length > 0) return arm(sid, e);
    e.state = "firing";
    Promise.resolve()
      .then(() => opts.fire(sid, e.kind, e.ctx))
      .catch((err: unknown): ReloadFireResult => {
        console.warn(`[reload-queue] fire failed session=${sid}: ${String(err)}`);
        return "error";
      })
      .then((result) => {
        if (entries.get(sid) !== e) return;
        if (result === "busy") return arm(sid, e);
        if (result === "inflight") {
          e.state = "inflight";
          return;
        }
        finish(sid, e, result === "done");
      });
  };

  return {
    enqueue(sid, eo) {
      const kind = eo.kind ?? "reload";
      const existing = entries.get(sid);
      if (existing) {
        if (kind === "swap") existing.kind = "swap";
        existing.ctx = eo.ctx;
        if (eo.onTerminal) existing.listeners.push(eo.onTerminal);
        return "merged";
      }
      const e: Entry<C> = { kind, ctx: eo.ctx, firstAt: now(), state: "waiting", listeners: eo.onTerminal ? [eo.onTerminal] : [] };
      entries.set(sid, e);
      if (!eo.silent) opts.onDeferred(sid, opts.busyReasons(sid, eo.ctx), eo.ctx);
      arm(sid, e);
      return "deferred";
    },
    has: (sid) => entries.has(sid),
    kindOf: (sid) => entries.get(sid)?.kind,
    settle(sid, result) {
      const e = entries.get(sid);
      if (!e || e.state !== "inflight") return;
      if (result === "busy") return arm(sid, e);
      finish(sid, e, result);
    },
    pending: () => [...entries.keys()],
    _reset() {
      for (const e of entries.values()) if (e.timer) clearTimeout(e.timer);
      entries.clear();
    },
  };
}
