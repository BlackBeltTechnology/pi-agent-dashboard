/**
 * The single server-side reload entry point.
 *
 * Every reload trigger — the reload button / `/reload` in the composer,
 * `scripts/reload-all.sh`, the pi retry-policy settings save, package
 * install/remove, and `POST /api/resources/reload` — routes through
 * `dispatchReload`. (pi-core update is a *runtime swap*, not a reload, and is
 * routed to `respawnForRuntimeSwap` directly by its own call site.)
 *
 * Resolution ladder:
 *   1. Busy (`busyReasons`: streaming, compacting, settling, background work,
 *      awaiting a fresh heartbeat, a forwarded reload in flight, or a bridge
 *      that dropped < 120 s ago while working) → DEFER on the single
 *      per-session queue with one `deferred` notice; it re-enters this ladder
 *      once idle. Never forced, never refused. A stale `streaming` of a bridge
 *      dead past the window is NOT busy — that is the respawn rescue.
 *      See change: fix-reload-during-run.
 *   2. Headless PID → kill-and-respawn. This is the only mechanism that
 *      actually reloads a headless session (see below).
 *   3. No PID but a live bridge → forward `/reload` (terminal-hosted case).
 *      The bridge reloads in-process by self-dispatching its
 *      `/__dashboard_reload` command (pi >= 0.84.2). At most one forwarded
 *      reload is in flight per session; a server deadline backstops the
 *      bridge's feedback (see "Forwarded-reload watch" below).
 *   4. Neither → a terminal `error`. A session with NO registered PID is NEVER
 *      respawned: that would start a second pi process against a
 *      terminal-hosted session's file.
 *
 * ## Why there is no in-process path for headless sessions
 *
 * An earlier revision wrote `/__dashboard_reload` to the session's RPC keeper,
 * on the claim that pi's RPC mode runs a dispatched line through
 * `session.prompt()` WITH command handling. Measured in the docker harness
 * with `keeperLog.capturePiOutput = true`: it does not. pi delivered the
 * literal text to the MODEL as an ordinary user prompt and produced a full
 * agent turn. (Measured on pi < 0.84.2. Since 0.84.2 the RPC-mode `prompt()`
 * path DOES honor `expandPromptTemplates` — which is what change
 * `retire-slash-dispatch-via-expand-prompt-templates` relies on for extension
 * slash commands via `pi.sendUserMessage`; this is about the `/__dashboard_reload`
 * sentinel, which is still never written to the keeper.) A pi BUILT-IN (`/help`)
 * written to the same socket behaved
 * identically, so this is not the `__` prefix and not our registration.
 *
 * Dispatching a reload that way would inject a junk user message into the
 * operator's transcript, burn a model round-trip, and report `completed`
 * because the socket write succeeded — strictly worse than the silent no-op it
 * was meant to fix. Do not reintroduce it without re-measuring pi first.
 *
 * Feedback contract: exactly one terminal `command_feedback` per reload,
 * always keyed `/reload` regardless of which path resolved it.
 *
 * See change: fix-out-of-band-reload.
 */
import type { HeadlessPidRegistry } from "../spawn-process/headless-pid-registry.js";
import { createReloadQueue, type ReloadFireResult, type ReloadQueueKind } from "../runtime-overlay/deferred-reloader.js";
import { getReloadLiveness, type ReloadLiveness } from "./reload-liveness.js";

/** The command every reload's terminal feedback is keyed by. */
const RELOAD_COMMAND = "/reload";

const RELOAD_NO_PATH_MESSAGE =
  "No reload path available for this session (no headless process, no bridge connection).";
const RELOAD_SESSION_NOT_FOUND_MESSAGE = "Session not found";
const RELOAD_TIMEOUT_MESSAGE =
  "Reload did not run: the session stayed busy for 10 minutes. Reload it manually once it is idle.";
const RELOAD_ENDED_MESSAGE = "Reload did not run: the session ended.";

/**
 * Deadline for the bridge's terminal `/reload` feedback after a forward. Above
 * the bridge's own 60 s finish timeout plus reconnect slack, so the two never
 * race into a double feedback.
 */
export const FORWARDED_RELOAD_DEADLINE_MS = 75_000;
const RELOAD_DEADLINE_MESSAGE =
  "Reload did not report completion within 75 s — check the pi terminal.";

/** D4: a disconnected session that was working stays busy this long after the observed socket close. */
export const DISCONNECTED_GRACE_MS = 120_000;

/** A (re)connected session whose bridge has not reported its state stays busy at most this long. */
export const RECONNECT_REPORT_GRACE_MS = 120_000;

/** Module load ≈ server start; the D4 server-start rule measures from here. */
const SERVER_STARTED_AT = Date.now();

/** What `dispatchReload` actually did. Returned for fan-out accounting. */
export type ReloadOutcome =
  /** Kill-and-respawn ran and landed. */
  | "respawn"
  /** Forwarded to the bridge over the session WebSocket. */
  | "forwarded"
  /** Busy: queued, one `deferred` notice emitted (or re-queued silently at delivery). */
  | "deferred"
  /** Joined an already queued or in-flight reload; no feedback of its own. */
  | "merged"
  /** No path, or the respawn failed (terminal `error` emitted). */
  | "error";

/** Why a session is busy (design D1). */
export type BusyReason =
  | "streaming"
  | "compacting"
  | "settling"
  | `background:${string}`
  | "awaiting-fresh-heartbeat"
  | "reload-in-flight"
  | "bridge-down-recent";

/** Minimal session shape the ladder reads. */
interface ReloadSessionSnapshot {
  status: string;
  compacting?: boolean;
  closedReason?: string;
}

export interface BusyEnv {
  connected: boolean;
  hasLivePid: boolean;
  serverStartedAt: number;
  reloadArmed: boolean;
  now: number;
}

/**
 * THE busy predicate (D1) — every reload trigger reads it. Pure.
 *
 * Connected: streaming, compacting, settling (D2, capable bridges only),
 * `background:<kind>` (D3), `awaiting-fresh-heartbeat` (a capable bridge's
 * last live settle is newer than its last heartbeat sample, bridge clock; or
 * any bridge that has not reported its state since it (re)connected, capped).
 * Any state: `reload-in-flight`. Disconnected: ONLY `bridge-down-recent`
 * (D4) — no stored latch counts past the window, so a dead bridge stays
 * reloadable. A headless session whose pi is gone is never busy.
 */
export function busyReasons(
  session: ReloadSessionSnapshot,
  liveness: ReloadLiveness | undefined,
  env: BusyEnv,
): BusyReason[] {
  const reasons: BusyReason[] = [];
  if (env.connected) {
    if (session.status === "streaming") reasons.push("streaming");
    if (session.compacting === true) reasons.push("compacting");
    if (liveness?.capable && liveness.settling) reasons.push("settling");
    for (const w of liveness?.backgroundWork ?? []) {
      const r = `background:${w.kind}` as const;
      if (w.count > 0 && !reasons.includes(r)) reasons.push(r);
    }
    const settledSinceBeat =
      liveness?.capable === true &&
      liveness.lastSettleTs !== undefined &&
      liveness.lastSettleTs > (liveness.sampledAt ?? Number.NEGATIVE_INFINITY);
    const unreported =
      liveness?.awaitingReportSince !== undefined && env.now - liveness.awaitingReportSince < RECONNECT_REPORT_GRACE_MS;
    if (settledSinceBeat || unreported) {
      reasons.push("awaiting-fresh-heartbeat");
    }
  }
  if (env.reloadArmed) reasons.push("reload-in-flight");
  if (!env.connected) {
    // Headless with a live PID, or terminal-hosted (never had a headless PID).
    const eligible = env.hasLivePid || liveness?.headless !== true;
    if (eligible) {
      if (liveness?.closedAt !== undefined) {
        if (liveness.working && env.now - liveness.closedAt < DISCONNECTED_GRACE_MS) reasons.push("bridge-down-recent");
      } else if (!liveness?.everConnected && env.now - env.serverStartedAt < DISCONNECTED_GRACE_MS) {
        reasons.push("bridge-down-recent");
      }
    }
  }
  return reasons;
}

/** Operator-facing text of a busy reason (the `deferred` notice). */
function describeReasons(reasons: readonly string[], liveness: ReloadLiveness | undefined): string {
  const parts = reasons.map((r) => {
    if (r === "streaming") return "agent is responding";
    if (r === "compacting") return "context compaction";
    if (r === "settling") return "run is settling";
    if (r === "awaiting-fresh-heartbeat") return "waiting for the session's state";
    if (r === "reload-in-flight") return "a reload is in flight";
    if (r === "bridge-down-recent") return "bridge reconnecting";
    if (r.startsWith("background:")) {
      const kind = r.slice("background:".length);
      const w = liveness?.backgroundWork.find((x) => x.kind === kind && x.count > 0);
      const label = w?.label ? ` ${w.label}` : "";
      const count = w && w.count > 1 ? ` ×${w.count}` : "";
      return `running ${kind}${label}${count}`;
    }
    return r;
  });
  return `Reload waits until the session is idle (${parts.join(", ")}).`;
}

/** Per-call options for `dispatchReload`. */
export interface DispatchReloadOptions {
  /** Names the trigger in the outcome log line (`composer`, `settings`, `package`, …). */
  trigger?: string;
  /** `swap` = pi-core runtime swap (kill-and-respawn on the new runtime); default `reload`. */
  kind?: ReloadQueueKind;
  /**
   * Fired once with this request's terminal: immediately for a respawn / error,
   * on the bridge's feedback (or deadline) for a forward, and on the queue
   * entry's terminal for a deferred or merged request (`true` = completed).
   */
  onTerminal?: (sessionId: string, ok: boolean) => void;
}

/** Result of the respawn helper's own last-moment check and spawn. */
export type RespawnResult = "completed" | "error" | "busy";

export interface DispatchReloadContext {
  headlessPidRegistry: Pick<HeadlessPidRegistry, "getPid" | "listSessions">;
  getSession(sessionId: string): ReloadSessionSnapshot | undefined;
  isSessionConnected(sessionId: string): boolean;
  /** Returns false when the socket is closed/absent — the reload was NOT delivered. */
  sendToSession(sessionId: string, text: string): boolean;
  /**
   * Kill-and-respawn the headless pi process (a `swap` also checks it is
   * swappable). Emits its own terminal `command_feedback` for `completed` /
   * `error`; `busy` (last-moment check) emits nothing and is re-queued.
   */
  respawn(sessionId: string, kind: ReloadQueueKind): Promise<RespawnResult>;
  /** Persist + broadcast a `command_feedback` for `sessionId`. */
  emitCommandFeedback(
    sessionId: string,
    command: string,
    status: "completed" | "error" | "deferred",
    message?: string,
  ): void;
  /** Liveness source; defaults to the module map fed by `wireEvents`. */
  getLiveness?(sessionId: string): ReloadLiveness | undefined;
  /** Closed / removed / pi exited (a bridge-disconnect stamp is not an end). */
  isSessionEnded?(sessionId: string): boolean;
  serverStartedAt?: number;
  now?(): number;
}

/** `busyReasons` for a session, reading the context. Empty for an unknown session. */
export function reloadBusyReasons(sessionId: string, ctx: DispatchReloadContext): BusyReason[] {
  const session = ctx.getSession(sessionId);
  if (!session) return [];
  return busyReasons(session, (ctx.getLiveness ?? getReloadLiveness)(sessionId), {
    connected: ctx.isSessionConnected(sessionId),
    hasLivePid: ctx.headlessPidRegistry.getPid(sessionId) !== undefined,
    serverStartedAt: ctx.serverStartedAt ?? SERVER_STARTED_AT,
    reloadArmed: forwardedReloads.has(sessionId),
    now: ctx.now ? ctx.now() : Date.now(),
  });
}

function isEnded(sessionId: string, ctx: DispatchReloadContext): boolean {
  if (ctx.isSessionEnded) return ctx.isSessionEnded(sessionId);
  const s = ctx.getSession(sessionId);
  if (!s) return true;
  if (s.status === "ended" && s.closedReason === "manual") return true;
  const l = (ctx.getLiveness ?? getReloadLiveness)(sessionId);
  return (
    l?.headless === true &&
    ctx.headlessPidRegistry.getPid(sessionId) === undefined &&
    !ctx.isSessionConnected(sessionId)
  );
}

function logOutcome(trigger: string | undefined, sessionId: string, outcome: string, reasons: readonly string[] = []): void {
  console.log(
    `[reload] trigger=${trigger ?? "unknown"} session=${sessionId} outcome=${outcome}${reasons.length ? ` reasons=${reasons.join(",")}` : ""}`,
  );
}

/**
 * Respawns currently in flight, keyed by session id.
 *
 * Without this, two reloads that arrive before the first respawn registers its
 * new PID both observe the OLD pid, both kill it, and both call
 * `spawnPiSession` — leaving one orphaned pi process the registry no longer
 * tracks (it only remembers the last registration). Concurrent callers now
 * await the SAME respawn instead of starting a competing one.
 *
 * Keyed per session, cleared in `finally`, so a failed respawn does not wedge
 * the session against future reloads.
 */
const inFlightRespawns = new Map<string, Promise<RespawnResult>>();

/**
 * Forwarded-reload watch (design D5). One entry per session with a forwarded
 * `/reload` whose terminal feedback has not arrived. Independent of connection
 * state: the reload itself unregisters and re-registers the session. Cleared
 * only by `settleForwardedReload` or the deadline. In-memory by design — a
 * server restart drops pending watches and emits nothing.
 *
 * `listeners` observe the terminal (joined requests add theirs); `onBusy`
 * re-queues when the bridge reports pi refused the reload as busy.
 */
interface ForwardedWatch {
  timer: ReturnType<typeof setTimeout>;
  armedAt: number;
  listeners: Array<(ok: boolean) => void>;
  onBusy: () => void;
}
const forwardedReloads = new Map<string, ForwardedWatch>();

/** True while a forwarded `/reload` for the session has not yet reported. */
export function isReloadArmed(sessionId: string): boolean {
  return forwardedReloads.has(sessionId);
}

function notify(listeners: ReadonlyArray<(ok: boolean) => void>, sessionId: string, ok: boolean): void {
  for (const l of listeners) {
    try {
      l(ok);
    } catch (err) {
      console.warn(`[reload] terminal listener failed for session ${sessionId}:`, err);
    }
  }
}

/**
 * Sessions whose deadline expired: the bridge's late terminal feedback is
 * dropped (the server already reported `error`). TTL-bounded; cleared by the
 * next arm, so a retry's truthful feedback is never eaten.
 */
const expiredForwardedReloads = new Map<string, ReturnType<typeof setTimeout>>();

function clearExpiredMark(sessionId: string): void {
  const t = expiredForwardedReloads.get(sessionId);
  if (t !== undefined) {
    clearTimeout(t);
    expiredForwardedReloads.delete(sessionId);
  }
}

function armForwardedReload(
  sessionId: string,
  emitCommandFeedback: DispatchReloadContext["emitCommandFeedback"],
  listeners: Array<(ok: boolean) => void>,
  onBusy: () => void,
): void {
  clearExpiredMark(sessionId);
  const timer = setTimeout(() => {
    const armed = forwardedReloads.get(sessionId);
    if (armed?.timer !== timer) return;
    forwardedReloads.delete(sessionId);
    console.warn(`[reload] forwarded reload deadline expired for session ${sessionId}`);
    emitCommandFeedback(sessionId, RELOAD_COMMAND, "error", RELOAD_DEADLINE_MESSAGE);
    notify(armed.listeners, sessionId, false);
    const ttl = setTimeout(() => expiredForwardedReloads.delete(sessionId), FORWARDED_RELOAD_DEADLINE_MS);
    ttl.unref?.();
    expiredForwardedReloads.set(sessionId, ttl);
  }, FORWARDED_RELOAD_DEADLINE_MS);
  timer.unref?.();
  forwardedReloads.set(sessionId, { timer, armedAt: Date.now(), listeners, onBusy });
  console.log(`[reload] forwarded reload armed for session ${sessionId}`);
}

/**
 * Called for every terminal `/reload` `command_feedback` from a bridge.
 * `result` is `false` for an `error`, `"busy"` for a bridge-reported pi busy
 * refusal (re-queued silently, never terminal).
 *   - `"settled"`: a live watch was cleared; pass the event through (a busy
 *     refusal is dropped by `routeReloadFeedback`).
 *   - `"drop"`: the deadline already reported for this session; drop it.
 *   - `"none"`: no watch; pass the event through.
 */
export function settleForwardedReload(
  sessionId: string,
  result: boolean | "busy" = true,
): "settled" | "drop" | "none" {
  const watch = forwardedReloads.get(sessionId);
  if (watch) {
    clearTimeout(watch.timer);
    forwardedReloads.delete(sessionId);
    console.log(`[reload] forwarded reload settled for session ${sessionId} (${String(result)})`);
    if (result === "busy") watch.onBusy();
    else notify(watch.listeners, sessionId, result);
    return "settled";
  }
  if (expiredForwardedReloads.has(sessionId)) {
    clearExpiredMark(sessionId);
    console.warn(`[reload] dropped late reload feedback for session ${sessionId}`);
    return "drop";
  }
  return "none";
}

/** True when `data` is a terminal `/reload` `command_feedback` payload. */
export function isTerminalReloadFeedback(data: unknown): boolean {
  const d = data as { command?: unknown; status?: unknown } | null | undefined;
  return d?.command === RELOAD_COMMAND && (d.status === "completed" || d.status === "error");
}

/**
 * Event-wiring hook for an inbound bridge `event_forward`, run BEFORE the
 * replay-skip early return. Returns `"handled"` when the caller must stop:
 * the event was a late terminal `/reload` feedback (dropped), a pi busy
 * refusal of a forwarded reload (re-queued, dropped), or it arrived inside a
 * replay-skip window and was persisted + broadcast here, since the skip path
 * would otherwise discard it. `"continue"` otherwise.
 * See change: fix-terminal-session-dashboard-reload (D5), fix-reload-during-run.
 */
export function routeReloadFeedback(
  sessionId: string,
  event: { eventType: string; data?: unknown },
  opts: { inReplaySkipWindow: boolean; persistAndBroadcast: () => void },
): "handled" | "continue" {
  if (event.eventType !== "command_feedback" || !isTerminalReloadFeedback(event.data)) return "continue";
  const d = event.data as { status: string; busy?: unknown };
  const result = d.status === "completed" ? true : d.busy === true ? "busy" : false;
  const settled = settleForwardedReload(sessionId, result);
  if (settled === "drop") return "handled";
  if (settled === "settled" && result === "busy") return "handled";
  if (opts.inReplaySkipWindow) {
    opts.persistAndBroadcast();
    return "handled";
  }
  return "continue";
}

// ── The single per-session queue (D5) ───────────────────────────────────

const reloadQueue = createReloadQueue<DispatchReloadContext>({
  busyReasons: (sid, ctx) => reloadBusyReasons(sid, ctx),
  isEnded,
  fire: async (sid, kind, ctx): Promise<ReloadFireResult> => {
    const r = await deliver(sid, kind, ctx, {
      listeners: [(ok) => reloadQueue.settle(sid, ok)],
      onBusy: () => reloadQueue.settle(sid, "busy"),
    });
    logOutcome("queue", sid, r === "busy" ? "requeued" : r);
    if (r === "respawn") return "done";
    if (r === "forwarded") return "inflight";
    return r;
  },
  onDeferred: (sid, reasons, ctx) =>
    ctx.emitCommandFeedback(sid, RELOAD_COMMAND, "deferred", describeReasons(reasons, (ctx.getLiveness ?? getReloadLiveness)(sid))),
  onDrop: (sid, reason, ctx) =>
    ctx.emitCommandFeedback(sid, RELOAD_COMMAND, "error", reason === "timeout" ? RELOAD_TIMEOUT_MESSAGE : RELOAD_ENDED_MESSAGE),
});

// ── Arg-form `/reload …` text waits on the same rule (D5, last bullet) ──
// pi's slash parsing of such text is unverified, so it is forwarded unchanged
// only while the session is not busy. Per-session FIFO of pending forwards;
// one `deferred` notice per waiting batch, same 2 s re-check and 10 min bound.
const pendingPromptForwards = new Map<string, Array<() => boolean>>();
const promptQueue = createReloadQueue<DispatchReloadContext>({
  busyReasons: (sid, ctx) => reloadBusyReasons(sid, ctx),
  isEnded,
  fire: async (sid) => {
    const forwards = pendingPromptForwards.get(sid) ?? [];
    pendingPromptForwards.delete(sid);
    let ok = true;
    for (const f of forwards) ok = f() && ok;
    logOutcome("queue", sid, ok ? "forwarded-text" : "error");
    return ok ? "done" : "error";
  },
  onDeferred: (sid, reasons, ctx) =>
    ctx.emitCommandFeedback(sid, RELOAD_COMMAND, "deferred", describeReasons(reasons, (ctx.getLiveness ?? getReloadLiveness)(sid))),
  onDrop: (sid, reason, ctx) => {
    pendingPromptForwards.delete(sid);
    ctx.emitCommandFeedback(sid, RELOAD_COMMAND, "error", reason === "timeout" ? RELOAD_TIMEOUT_MESSAGE : RELOAD_ENDED_MESSAGE);
  },
});

/**
 * Forward a non-bare `/reload…` text (`forward()`) now when the session is not
 * busy, else hold it until idle. Returns what happened.
 */
export function forwardReloadTextWhenIdle(
  sessionId: string,
  ctx: DispatchReloadContext,
  forward: () => boolean,
  trigger?: string,
): "forwarded" | "deferred" | "error" {
  const reasons = reloadBusyReasons(sessionId, ctx);
  if (reasons.length === 0 && !promptQueue.has(sessionId)) return forward() ? "forwarded" : "error";
  const list = pendingPromptForwards.get(sessionId) ?? [];
  list.push(forward);
  pendingPromptForwards.set(sessionId, list);
  promptQueue.enqueue(sessionId, { ctx });
  logOutcome(trigger, sessionId, "deferred-text", reasons);
  return "deferred";
}

/** Sessions with a queued (deferred) reload or swap. */
export function pendingReloads(): string[] {
  return reloadQueue.pending();
}

/**
 * Deliver a reload now (the session was judged idle). Returns `busy` when the
 * respawn's last-moment check found the session busy — the caller re-queues.
 */
async function deliver(
  sessionId: string,
  kind: ReloadQueueKind,
  ctx: DispatchReloadContext,
  watch: { listeners: Array<(ok: boolean) => void>; onBusy: () => void },
): Promise<"respawn" | "forwarded" | "busy" | "error"> {
  // ── Join an in-flight respawn BEFORE the PID gate. The kill half of a
  // respawn removes the old PID, so a concurrent reload that checked the
  // registry first would see no PID and report a spurious error.
  const inFlight = inFlightRespawns.get(sessionId);
  if (inFlight) return mapRespawn(await inFlight);

  // ── Ladder step 2: kill-and-respawn, the only real reload for a headless
  // session. A swap always goes here: the respawn helper reports a session
  // that cannot be swapped as `error`.
  if (kind === "swap" || ctx.headlessPidRegistry.getPid(sessionId) !== undefined) {
    const run = ctx.respawn(sessionId, kind).finally(() => inFlightRespawns.delete(sessionId));
    inFlightRespawns.set(sessionId, run);
    return mapRespawn(await run);
  }

  // ── Ladder step 3: forward to the bridge (terminal-hosted). Gated on
  // `sendToSession`'s RETURN VALUE, not the connection probe alone: the socket
  // can close between the two.
  if (ctx.isSessionConnected(sessionId) && ctx.sendToSession(sessionId, RELOAD_COMMAND)) {
    armForwardedReload(sessionId, ctx.emitCommandFeedback, watch.listeners, watch.onBusy);
    return "forwarded";
  }

  // ── Ladder step 4: nothing left to try. Never respawn a PID-less session.
  ctx.emitCommandFeedback(sessionId, RELOAD_COMMAND, "error", RELOAD_NO_PATH_MESSAGE);
  return "error";
}

function mapRespawn(r: RespawnResult): "respawn" | "error" | "busy" {
  return r === "completed" ? "respawn" : r;
}

/** Synchronous first step of a reload: queued (deferred / merged) or started now. */
export type ReloadClassification =
  | { queued: "deferred" | "merged" }
  | { started: Promise<ReloadOutcome> };

/**
 * Decide synchronously whether a reload is queued or starts now (D5). The
 * fire-and-forget fan-outs count `started` / `queued` without awaiting.
 */
export function classifyReload(
  sessionId: string,
  ctx: DispatchReloadContext,
  opts: DispatchReloadOptions = {},
): ReloadClassification {
  const kind = opts.kind ?? "reload";
  const onTerminal = opts.onTerminal ? (ok: boolean) => opts.onTerminal?.(sessionId, ok) : undefined;

  if (!ctx.getSession(sessionId)) {
    ctx.emitCommandFeedback(sessionId, RELOAD_COMMAND, "error", RELOAD_SESSION_NOT_FOUND_MESSAGE);
    onTerminal?.(false);
    logOutcome(opts.trigger, sessionId, "error");
    return { started: Promise.resolve("error") };
  }

  // A queued entry absorbs every later request (a swap upgrades it).
  if (reloadQueue.has(sessionId)) {
    reloadQueue.enqueue(sessionId, { kind, ctx, onTerminal });
    logOutcome(opts.trigger, sessionId, "merged");
    return { queued: "merged" };
  }

  // A forwarded reload in flight: join it — no second forward, no feedback.
  // A swap cannot ride a forward (it needs a respawn): it queues behind it.
  const watch = forwardedReloads.get(sessionId);
  if (watch && kind === "reload") {
    if (onTerminal) watch.listeners.push(onTerminal);
    logOutcome(opts.trigger, sessionId, "merged", ["reload-in-flight"]);
    return { queued: "merged" };
  }

  const reasons = reloadBusyReasons(sessionId, ctx);
  if (reasons.length > 0) {
    reloadQueue.enqueue(sessionId, { kind, ctx, onTerminal });
    logOutcome(opts.trigger, sessionId, "deferred", reasons);
    return { queued: "deferred" };
  }

  const listeners = onTerminal ? [onTerminal] : [];
  const requeue = () => {
    reloadQueue.enqueue(sessionId, { kind, ctx, silent: true, onTerminal: (ok) => notify(listeners, sessionId, ok) });
  };
  const started = deliver(sessionId, kind, ctx, { listeners, onBusy: requeue }).then((r): ReloadOutcome => {
    if (r === "busy") {
      requeue();
      logOutcome(opts.trigger, sessionId, "deferred", ["delivery-race"]);
      return "deferred";
    }
    if (r !== "forwarded") notify(listeners, sessionId, r === "respawn");
    logOutcome(opts.trigger, sessionId, r);
    return r;
  });
  return { started };
}

/**
 * THE reload entry point. Busy → deferred on the queue (one notice);
 * otherwise the ladder runs now. Resolves with what happened.
 */
export async function dispatchReload(
  sessionId: string,
  ctx: DispatchReloadContext,
  opts: DispatchReloadOptions = {},
): Promise<ReloadOutcome> {
  const c = classifyReload(sessionId, ctx, opts);
  return "queued" in c ? c.queued : c.started;
}

/** Test-only: drop every watch, expired mark, and queued entry. */
export function _resetForwardedReloads(): void {
  for (const w of forwardedReloads.values()) clearTimeout(w.timer);
  forwardedReloads.clear();
  for (const t of expiredForwardedReloads.values()) clearTimeout(t);
  expiredForwardedReloads.clear();
  reloadQueue._reset();
  promptQueue._reset();
  pendingPromptForwards.clear();
  inFlightRespawns.clear();
}

/**
 * The session ids a reload fan-out should target: everything with a live
 * bridge connection UNION everything the registry knows is alive. The union is
 * what makes the respawn path reachable from an automated trigger — a headless
 * session with a dead bridge is invisible to `getConnectedSessionIds()` and
 * stamped `ended` in `sessionManager`, yet its pi is alive and respawnable.
 */
export function reloadTargetSessionIds(
  connectedIds: readonly string[],
  registry: Pick<HeadlessPidRegistry, "listSessions">,
): string[] {
  const ids = new Set<string>(connectedIds);
  for (const entry of registry.listSessions()) ids.add(entry.sessionId);
  return [...ids];
}
