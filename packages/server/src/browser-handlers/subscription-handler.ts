/**
 * Subscription message handlers: subscribe, unsubscribe.
 */

import type {
  BrowserToServerMessage,
  HistoryBackfillResultMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { ReplayWindowMode } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import type { WebSocket } from "ws";
import {
  type PendingAttachment,
  prepareEventForIngest,
} from "../attachments/attachment-ingest.js";
import { createAttachmentResolver } from "../attachments/attachment-resolver.js";
import { maybeSharedPackageRefresh } from "../model-proxy/package-model-refresh.js";
import type { StoredEvent } from "../persistence/memory-event-store.js";
import { pluginIntentCache } from "../plugin-intent-cache.js";
import { getPluginPolicyRegistry } from "../plugin-policy-registry.js";
import { knownContextWindow } from "../session/context-window.js";
import { extractStatsFromEvents } from "../session/event-status-extraction.js";
import { findBackfillOpenToolCalls } from "../session/open-tool-calls.js";
import { compactEventsForReplay } from "../session/replay-compaction.js";
import { truncateToolResultForReplay } from "../session/replay-truncate.js";
import {
  chooseHydrationSource,
  type RetainedTranscriptState,
  readRetainedTranscript,
} from "../session/retained-transcript.js";
import { originOf } from "../session/session-origin.js";
import type { BrowserHandlerContext } from "./handler-context.js";

/**
 * The shape both hydration sources settle to. The retained path produces it
 * synchronously; the disk path returns it from the load-worker pool.
 * See change: serve-retained-remote-transcripts.
 */
interface LoadResultLike {
  success: boolean;
  events: Array<{ eventType: string; timestamp: number; data: Record<string, unknown> }>;
  error?: string;
  /** Skip-wipe fingerprint source. See change: fix-large-session-resume-replay (D5). */
  entryCount?: number;
  leafEntryId?: string;
}

/**
 * A subscriber with nothing to read yet because a bridge is replaying the
 * session: keepalive the client's replay-in-flight state until the replay exit
 * flush (or the unregister terminal batch) ends it with `isLast: true`. The
 * controller stops the keepalive BEFORE it flushes, so no empty marker can
 * follow the terminal batch; a closed socket stops its own.
 * See change: fix-large-session-resume-replay (D6).
 */
function waitForBridgeReplay(
  ws: WebSocket,
  sessionId: string,
  ctx: BrowserHandlerContext,
  opts: { prime: boolean },
): void {
  const controller = ctx.replayState?.controller;
  if (!controller) return;
  const { sendTo } = ctx;
  if (opts.prime) sendTo(ws, { type: "event_replay", sessionId, events: [], isLast: false });
  let removeWaiter = (): void => {};
  let timer: ReturnType<typeof setInterval> | null = setInterval(() => {
    if (ws.readyState !== ws.OPEN) {
      stop();
      removeWaiter();
      return;
    }
    sendTo(ws, { type: "event_replay", sessionId, events: [], isLast: false });
  }, controller.keepaliveMs);
  timer.unref?.();
  function stop(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }
  removeWaiter = controller.addWaiter(sessionId, stop);
  ws.once("close", () => {
    stop();
    removeWaiter();
  });
}

/**
 * Raised 50 → 200. Each batch is one client React commit, so a large warm
 * window used to cost hundreds of commits. With `compactEventsForReplay`
 * removing the superseded snapshot updates, a 200-event batch stays well under
 * BACKPRESSURE_THRESHOLD. See change: compact-warm-replay-stream (D5).
 */
const REPLAY_BATCH_SIZE = 200;
/** Max buffered bytes before pausing replay sends (1MB) */
const BACKPRESSURE_THRESHOLD = 1_024 * 1_024;

const isBackedUp = (ws: WebSocket): boolean => ws.readyState === ws.OPEN && ws.bufferedAmount > BACKPRESSURE_THRESHOLD;

/** Resolve once the socket is below the threshold, or no longer open. */
async function waitForDrain(ws: WebSocket): Promise<void> {
  for (let delayMs = 10; isBackedUp(ws); delayMs = 50) {
    await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  }
}

/**
 * Interval between cold-hydration keepalive markers. While `loadSessionEvents`
 * parses a large on-disk session, re-emit the empty non-terminal
 * `event_replay { events: [], isLast: false }` so the client's hydration ceiling
 * never lapses and flashes "No messages yet". ≪ the client's HYDRATE_CEILING_MS.
 * See change: fix-history-loading-false-empty-flash.
 */
const HYDRATE_HEARTBEAT_MS = 10000;

/**
 * Head/tail window geometry. `HEAD_RATIO` of the budget goes to the head,
 * floored at `HEAD_MIN` and capped at `HEAD_CAP`; the remainder is the tail.
 *
 * The floor is load-bearing: a bare `min(HEAD_CAP, floor(limit * 0.1))` yields
 * `head = 0` for any limit under 10, silently degrading to tail-only — the
 * shape D3 exists to reject. `HEAD_MIN` plus the config-level
 * `MIN_REPLAY_WINDOW` makes a head-free window unreachable by configuration.
 * See change: lazy-load-session-history (D3).
 */
const HEAD_RATIO = 0.1;
export const HEAD_MIN = 20;
export const HEAD_CAP = 200;
/**
 * How far either cut edge may scan for a message boundary. Bounded so a window
 * computation can never degrade into a full scan of the array.
 * See change: lazy-load-session-history (D4).
 */
export const SNAP_LOOKUP = 200;
/**
 * Hard ceiling on the number of events one `history_backfill` may serve. The
 * count is attacker-controlled and is otherwise a request-amplification lever
 * — one small frame forcing an arbitrarily large serialize + send.
 *
 * It bounds EVENTS, never seq distance: the store may be holey (retention
 * trims events while their seqs survive), so a fixed seq span can enclose
 * arbitrarily few events and would cap how FAR a request reaches, not how
 * MUCH it delivers. On a contiguous store the two coincide.
 * See change: lazy-load-session-history (D9),
 * fix-history-backfill-holey-store (D1).
 */
export const MAX_BACKFILL_EVENTS = 500;

/**
 * Snap an inclusive LOWER cut forward to the next `message_start` / `turn_start`
 * within `SNAP_LOOKUP`. Returns `start` when no boundary is found — snapping is
 * best-effort and may only ever SHRINK the range.
 *
 * Extracted from `computeReplayWindow` so a backfill slice can snap its
 * gap-facing edge with the identical rule.
 * See change: fix-lazy-history-backfill-ux (D4).
 */
function snapLowerEdgeForward(events: StoredEvent[], start: number): number {
  const ceil = Math.min(events.length - 1, start + SNAP_LOOKUP);
  for (let i = start; i <= ceil; i++) {
    const type = events[i].event.eventType;
    if (type === "message_start" || type === "turn_start") return i;
  }
  return start;
}

/**
 * Snap an EXCLUSIVE upper cut backward to just past the last completed
 * `message_end` within `SNAP_LOOKUP`. Returns `end` when no boundary is found.
 * See change: fix-lazy-history-backfill-ux (D4).
 */
function snapUpperEdgeBack(events: StoredEvent[], end: number): number {
  const floor = Math.max(0, end - SNAP_LOOKUP);
  for (let i = end - 1; i >= floor; i--) {
    if (events[i].event.eventType === "message_end") return i + 1;
  }
  return end;
}

/** Per-(socket, session) gap bookkeeping for the backfill handler. */
interface GapState {
  /**
   * Last seq the client holds in the head; ADVANCES as backfill fills the gap
   * from the head side — but ONLY when `hasHead`. In a `tail-only` window it
   * stays `0` forever and the TAIL bound is the sole termination mechanism.
   * See change: add-tail-only-replay-window (D4).
   */
  headMaxSeq: number;
  /**
   * Whether this window HAS a head segment, derived from the configured mode
   * at the moment the window is computed — never read back from the
   * announcement, and never inferred from `headMaxSeq === 0`.
   *
   * The sentinel would work by accident and fail silently: `from === 1` with
   * `headMaxSeq === 0` satisfies `from === headMaxSeq + 1`, so the head credit
   * fires on a head that does not exist and sets `headMaxSeq = to`, poisoning
   * every later `remainingGapCount`.
   * See change: add-tail-only-replay-window (D4).
   */
  hasHead: boolean;
  /**
   * First seq of the tail segment; RETREATS as backfill fills the gap from the
   * tail side. Both edges are mutable: the gap is symmetric, and a served range
   * is credited to whichever edge it abuts (tail wins when it abuts both).
   * See change: fix-lazy-history-backfill-ux (D1, D1a).
   */
  tailMinSeq: number;
  /** Monotonic subscribe counter; a completion at a different value is stale. */
  generation: number;
  /** Single-flight latch. A second concurrent request is refused, not queued. */
  inFlight: boolean;
}

/**
 * Per-connection state, keyed weakly so a closed socket's entry is collectable
 * without an explicit teardown hook.
 */
const gapStates = new WeakMap<WebSocket, Map<string, GapState>>();

/**
 * Per-session in-flight RETAINED hydration, so two concurrent cold subscribes
 * coalesce onto ONE load + ingest + replay.
 *
 * Making the retained read `await` opened an interleaving the synchronous read
 * could not produce: previously its insert microtask drained before the next
 * WebSocket macrotask, so a second subscribe always saw
 * `eventStore.hasEvents(...) === true` and never hydrated. With an `await`, both
 * arms run — and `insertEvent` is NOT idempotent (fresh `seq` per call), so the
 * transcript would be inserted twice and both subscribers would render every
 * message twice.
 *
 * The value is the leader's hydration record: the settler callbacks a FOLLOWER
 * registered (each stops that follower's heartbeat, and may re-drive the
 * subscribe if the leader never replayed to it), plus the set of sockets the
 * leader's fan-out actually reached.
 *
 * Membership is recorded rather than inferred because the fan-out AWAITS per
 * subscriber, so a socket that subscribes mid-fan-out is neither in a snapshot
 * taken before it, nor a new leader — and a cancelled leader replays to nobody
 * at all. Either way the follower would otherwise wait on a settle that already
 * happened and then sit forever with a stopped heartbeat and no history.
 *
 * Only the retained path needs this: the local path's `loadingSet` already
 * answers a second subscribe with `already_loading`. The entry is deleted in a
 * `finally` — a leaked entry would wedge every later subscribe to that session.
 * See change: offload-retained-transcript-replay (D4).
 */
const retainedHydrations = new Map<
  string,
  { onSettled: Set<() => void>; replayed: WeakSet<WebSocket> }
>();

function gapMapFor(ws: WebSocket): Map<string, GapState> {
  let map = gapStates.get(ws);
  if (!map) {
    map = new Map();
    gapStates.set(ws, map);
  }
  return map;
}

/**
 * Bump the subscription generation for a (socket, session) and drop any gap
 * bookkeeping from the previous subscription. A backfill still in flight across
 * this boundary completes against the OLD window, so it is answered with
 * `stale_generation` rather than spliced — a late response computed against the
 * old window can carry seqs that overlap the new window's head or tail.
 * See change: lazy-load-session-history (D9).
 */
function bumpSubscriptionGeneration(ws: WebSocket, sessionId: string): number {
  const map = gapMapFor(ws);
  const prev = map.get(sessionId);
  const generation = (prev?.generation ?? 0) + 1;
  map.set(sessionId, { headMaxSeq: 0, tailMinSeq: 0, hasHead: true, generation, inFlight: false });
  return generation;
}

/**
 * Replays in flight: socket → session → the replay (subscribe, cold fan-out or
 * bridge exit flush) that owns the stream and its live-event mute. A replay may
 * wait for the shared send buffer, so whoever takes the stream over stops it:
 * sent late, an older batch would make the client rebuild from that batch alone.
 * See change: reduce-live-stream-bandwidth.
 */
const replayOwners = new WeakMap<WebSocket, Map<string, symbol>>();

/**
 * Take the stream over. `tookOver`: an older replay was still in flight. It may
 * have sent part of its batches, so only a full replay is safe after it.
 */
export function ownReplay(ws: WebSocket, sessionId: string): { tookOver: boolean; isStale: () => boolean; done: () => void } {
  const owners = replayOwners.get(ws) ?? new Map<string, symbol>();
  replayOwners.set(ws, owners);
  const tookOver = owners.has(sessionId);
  const token = Symbol(sessionId);
  owners.set(sessionId, token);
  const isStale = () => owners.get(sessionId) !== token;
  return {
    tookOver,
    isStale,
    done: () => {
      if (!isStale()) owners.delete(sessionId);
    },
  };
}

/**
 * Stop the replay in flight, if any, because the store was wiped. Returns true
 * when there was one; the caller now owns its mute.
 */
export function cancelReplay(ws: WebSocket, sessionId: string): boolean {
  return replayOwners.get(ws)?.delete(sessionId) ?? false;
}

/** Drop all gap bookkeeping for a (socket, session). Called on unsubscribe. */
export function clearGapState(ws: WebSocket, sessionId: string): void {
  gapStates.get(ws)?.delete(sessionId);
}

/** TEST-ONLY read of the recorded gap bounds for a (socket, session). */
export function peekGapState(ws: WebSocket, sessionId: string): Readonly<GapState> | undefined {
  return gapStates.get(ws)?.get(sessionId);
}

/** Index bounds of a computed replay window: `[0, headEnd)` ∪ `[tailStart, len)`. */
export interface ReplayWindow {
  /** Exclusive end index of the head segment. */
  headEnd: number;
  /** Inclusive start index of the tail segment. */
  tailStart: number;
}

/**
 * Compute the head/tail split for a compacted replay array, or `null` when the
 * window does not apply.
 *
 * The fits-entirely short-circuit (`compacted.length <= windowLimit`) is not an
 * optimization — it makes the overlap case UNREPRESENTABLE. `MIN_REPLAY_WINDOW`
 * is validated per-VALUE, not per-session, so a 40-event session under a
 * `1000` setting is always reachable; without the guard `head(100)` and
 * `tail(900)` overlap, emit duplicate seqs, and `gapCount` goes negative.
 *
 * Both cut edges SNAP, and both snaps SHRINK the window:
 *   - the tail's leading edge snaps FORWARD to the next `message_start` /
 *     `turn_start`. Forward, not backward, because backward snapping ADDS
 *     events beyond the budget — a user setting 500 could receive ~700, making
 *     `maxReplayEvents` a soft floor. Forward drops a few of the oldest tail
 *     events instead, so the budget stays a HARD cap.
 *   - the head's trailing edge snaps BACKWARD to a completed `message_end`, so
 *     the head cannot end on a dangling `message_start` and strand a
 *     permanently "streaming" row in the UI.
 *
 * Both are BEST-EFFORT: neither may find a boundary within `SNAP_LOOKUP`, so
 * the reducer must tolerate an orphan at either edge. Snapping raises quality;
 * reducer tolerance is the correctness guarantee.
 * MODE selects the SHAPE. In `tail-only` the whole budget goes to the tail and
 * `headEnd` is `0`: `HEAD_RATIO` / `HEAD_MIN` / `HEAD_CAP` are not consulted at
 * all, and the head-edge backward snap becomes INAPPLICABLE rather than
 * violated — there is no head edge to snap. The fits-entirely short-circuit
 * and the tail-edge forward snap are UNCONDITIONAL: the first makes the overlap
 * case unrepresentable and the second is what keeps the budget a hard cap, and
 * neither has anything to do with the head.
 * See change: lazy-load-session-history (D3, D4), add-tail-only-replay-window (D2).
 */
export function computeReplayWindow(
  compacted: StoredEvent[],
  windowLimit: number,
  mode: ReplayWindowMode = "head-tail",
): ReplayWindow | null {
  if (windowLimit <= 0) return null;
  if (compacted.length <= windowLimit) return null;

  if (mode === "tail-only") {
    const tailStart = snapLowerEdgeForward(compacted, compacted.length - windowLimit);
    return { headEnd: 0, tailStart };
  }

  const head = Math.min(HEAD_CAP, Math.max(HEAD_MIN, Math.floor(windowLimit * HEAD_RATIO)));
  const tail = windowLimit - head;

  // Head trailing edge → backward to a completed `message_end` (shrinks).
  const headEnd = snapUpperEdgeBack(compacted, head);
  // Tail leading edge → forward to the next message/turn start (shrinks).
  const tailStart = snapLowerEdgeForward(compacted, compacted.length - tail);

  // A snap must never invert the split (possible only for a degenerate array).
  if (tailStart < headEnd) return null;
  return { headEnd, tailStart };
}

/**
 * Send stored events to a WebSocket in batches with backpressure handling.
 * Yields between batches to let the event loop flush data and avoid OOM.
 *
 * Returns the PRE-compaction highest seq of the window, or 0 if nothing was
 * sent. Compaction can drop the highest-seq event (a still-superseded
 * `message_update`); returning the last SURVIVING seq would make
 * `clearReplaying` re-send already-covered events as a catch-up batch.
 * See change: compact-warm-replay-stream (D4).
 *
 * Exported so unit tests can drive the batching / backpressure / socket-close
 * paths directly, mirroring `replayUiState` / `replaySessionAssets`.
 *
 * `windowLimit` has THREE distinct meanings, and they must not be collapsed:
 *   - a POSITIVE number — the budget to window this full stream to;
 *   - `0` — explicitly unlimited;
 *   - ABSENT — "this array is not a windowable full stream" (a delta, or an
 *     empty payload). NOT "the caller forgot the config".
 *
 * Absent therefore must NOT fall back to the configured default: windowing a
 * genuine delta would punch a seq gap between what the client holds and what it
 * receives. The config default is applied once, at the config boundary in
 * `handleSubscribe`, which is the only place a programmatically constructed
 * server can arrive with no value at all.
 * See change: fix-lazy-history-backfill-ux (D7).
 *
 * The caller passes it ONLY when the array it hands over is a full stream (D1). When a window applies, a `history_window` message is
 * emitted BEFORE the first `event_replay` so the client can render the gap
 * affordance in the right place.
 * See change: lazy-load-session-history (D1, D2).
 */
export async function sendEventBatches(
  ws: WebSocket,
  sessionId: string,
  stored: StoredEvent[],
  sendTo: (ws: WebSocket, msg: ServerToBrowserMessage) => void,
  windowLimit?: number,
  mode: ReplayWindowMode = "head-tail",
  /**
   * Superseded-send probe, checked before every batch (and once up front). When
   * it answers true the send stops and returns 0; the caller unmutes the socket
   * without a catch-up. Absent ⇒ never stale.
   * See change: fix-large-session-resume-replay (D4).
   */
  isStale?: () => boolean,
  /**
   * Send a `session_state_reset` when NO window applies, so the replay-exit
   * flush always announces exactly one reset — the store may be head-trimmed
   * (first seq > 1), where the client's seq-1 reset rule cannot be relied on.
   */
  resetIfUnwindowed = false,
): Promise<number> {
  if (isStale?.()) return 0;
  // High-water mark is computed from the PRE-compaction window (D4).
  const preCompactionMaxSeq = stored.length > 0 ? stored[stored.length - 1].seq : 0;
  // Replay-only stream compaction: drop assistant `message_update` snapshots
  // superseded by a later `message_end`, bringing the warm (in-memory) window
  // down to the cold (on-disk) path's shape. The store keeps the full stream.
  // See change: compact-warm-replay-stream.
  const full = compactEventsForReplay(stored);
  // Window AFTER compaction (D2). Compaction is ~20:1, so budget spent
  // pre-compaction is mostly spent on snapshots discarded microseconds later;
  // the same N post-compaction buys far more actual conversation.
  //
  // D4 survives because `preCompactionMaxSeq` above is read from the FULL
  // INPUT array. It is emphatically NOT "the last event of the window":
  // compaction can drop the highest-seq event (a still-superseded
  // `message_update`) and the window can drop more. Deriving the return value
  // from `compacted` would return a lower seq and make `clearReplaying`
  // re-send already-delivered events.
  const replayWindow = computeReplayWindow(full, windowLimit ?? 0, mode);
  let compacted = full;
  if (replayWindow) {
    /**
     * The RESET lives here, not at the call sites. `sendEventBatches` is the
     * only function that knows a window was ACTUALLY applied, and the guard
     * previously sat at two of the four call sites — the cold-hydration
     * fan-out had none and relied on the reducer's `firstSeq === 1` rule,
     * which holds only because a head-tail window always starts at seq 1. In
     * `tail-only` the first delivered seq is `tailMinSeq > 1`, so a client
     * holding prior state would get the tail APPENDED onto stale rows.
     *
     * Emitting it here also makes the genuine-delta call site correct by
     * construction: it never windows, so it never resets.
     *
     * Ordering: reset → `history_window` → `event_replay`. The gap affordance
     * must never be announced ahead of the state wipe that precedes its
     * transcript. Landing AFTER `replaySessionAssets` is safe:
     * `session_state_reset` reduces to `createInitialState()` — transcript
     * state only — and `asset_register` is a documented no-op in that reducer,
     * so the asset registry survives and `pi-asset:` tokens still resolve.
     * See change: add-tail-only-replay-window (D3).
     */
    if (ws.readyState === ws.OPEN) {
      sendTo(ws, { type: "session_state_reset", sessionId });
    }
    compacted = [...full.slice(0, replayWindow.headEnd), ...full.slice(replayWindow.tailStart)];
    // `headEnd === 0` (tail-only) would index `full[-1]`. `0` is the ANNOUNCED
    // value and means "nothing above the gap", not "no window".
    const headMaxSeq = replayWindow.headEnd === 0 ? 0 : full[replayWindow.headEnd - 1].seq;
    const tailMinSeq = full[replayWindow.tailStart].seq;
    // `gapCount` counts the gap events the store ACTUALLY HOLDS — never the seq
    // distance. For a middle-trimmed session the stored array is itself
    // non-contiguous, so `tailMinSeq - headMaxSeq - 1` OVERSTATES what exists
    // and a "N earlier messages" divider would promise rows trimmed months ago.
    let gapCount = 0;
    let oldestGapSeq = 0;
    for (const e of stored) {
      if (e.seq > headMaxSeq && e.seq < tailMinSeq) {
        gapCount++;
        if (oldestGapSeq === 0) oldestGapSeq = e.seq;
      }
    }
    /**
     * Record the bounds so `handleHistoryBackfill` can clamp into them without
     * re-deriving the window.
     *
     * TERMINATION is driven by whichever bound the served range abuts. Since
     * `fix-lazy-history-backfill-ux` made backfill tail-anchored, that is
     * normally `tailMinSeq` RETREATING; `headMaxSeq` advances only in a
     * `head-tail` window, and in a `tail-only` one it never moves at all. The
     * old comment here named head-side advancement as THE mechanism, which was
     * already wrong after `fix-lazy` and is doubly wrong now.
     * See change: add-tail-only-replay-window (D4).
     *
     * Absent entry = this socket has no live subscription for the session (it
     * unsubscribed, or a direct call registered none). The announcement still
     * goes out — it is computed from the very events being delivered on this
     * call, so it is never stale relative to them — but there is no
     * subscription to record against. A client that has since re-subscribed is
     * protected by the `session_state_reset` that precedes every windowed
     * full-stream replay, which drops its gap state.
     */
    const gap = gapStates.get(ws)?.get(sessionId);
    if (gap) {
      gap.headMaxSeq = headMaxSeq;
      gap.tailMinSeq = tailMinSeq;
      // Derived from the MODE that produced this window, not from the bound.
      gap.hasHead = replayWindow.headEnd > 0;
    }
    if (ws.readyState === ws.OPEN) {
      sendTo(ws, { type: "history_window", sessionId, headMaxSeq, tailMinSeq, gapCount, oldestGapSeq, windowShape: mode });
    }
    // Plugin gap carry: after `history_window`, before the first `event_replay`,
    // through the same `sendTo` so it is never reordered behind the batches.
    // A windowed subscribe only; resident gap events only.
    // See change: move-subagents-to-plugin (D2).
    const carryRegistry = getPluginPolicyRegistry();
    if (ws.readyState === ws.OPEN && carryRegistry.hasReplayCarry()) {
      const frames = await carryRegistry.collectReplayCarries({
        sessionId,
        gapFromSeq: headMaxSeq + 1,
        gapToSeq: tailMinSeq - 1,
        head: full.slice(0, replayWindow.headEnd),
        tail: full.slice(replayWindow.tailStart),
        getGapEvents: () => stored.filter((e) => e.seq > headMaxSeq && e.seq < tailMinSeq),
      });
      if (isStale?.() || ws.readyState !== ws.OPEN) return 0;
      for (const frame of frames) {
        sendTo(ws, { type: "plugin_event_carry", sessionId, pluginId: frame.pluginId, events: frame.events });
      }
    }
  } else if (resetIfUnwindowed && ws.readyState === ws.OPEN) {
    sendTo(ws, { type: "session_state_reset", sessionId });
  }
  // Terminate an empty payload explicitly. The loop below cannot run when there
  // is nothing to batch, so without this a warm empty delta (or a cold session
  // that parses to zero events) would send NO `event_replay` at all and the
  // client's replay-in-flight flag would have no clearing edge. Only the empty
  // case: a non-empty payload's final batch already carries `isLast: true`, so
  // appending here unconditionally would double-terminate an exact multiple of
  // REPLAY_BATCH_SIZE. See change: show-replay-in-flight-indicator (D6).
  if (compacted.length === 0) {
    if (ws.readyState !== ws.OPEN) return 0;
    sendTo(ws, { type: "event_replay", sessionId, events: [], isLast: true });
    return preCompactionMaxSeq;
  }
  for (let i = 0; i < compacted.length; i += REPLAY_BATCH_SIZE) {
    // Right before the send: replays of other sessions share this buffer, and a
    // batch sent over the limit is shed, leaving a hole in the transcript.
    // See change: reduce-live-stream-bandwidth.
    if (isBackedUp(ws)) await waitForDrain(ws);
    if (ws.readyState !== ws.OPEN) return 0;
    if (isStale?.()) return 0;
    const batch = compacted.slice(i, i + REPLAY_BATCH_SIZE);
    sendTo(ws, {
      type: "event_replay",
      sessionId,
      // Strategy B (reduce-session-replay-traffic): pre-truncate heavy tool
      // results to the display form to trim replay bytes. Additive — the store
      // keeps the full body for develop's "Show full output" route; small
      // results and non-tool events pass through untouched.
      events: batch.map((e) => ({ seq: e.seq, event: truncateToolResultForReplay(e.event) })),
      isLast: i + REPLAY_BATCH_SIZE >= compacted.length,
    });
    // Yield to event loop between batches to allow GC and buffer flushing
    await new Promise<void>((r) => setImmediate(r));
  }
  if (isBackedUp(ws)) await waitForDrain(ws);
  return preCompactionMaxSeq;
}

/**
 * Replay extension-declared UI state to a single browser. Sends:
 *
 *   1. one `ui_modules_list` (when modules exist)                  — Phase 1
 *   2. one `ui_data_list` per cached `(event, items)` entry         — Phase 1
 *   3. one `ext_ui_decorator` per cached `Session.uiDecorators` entry — Phase 2
 *
 * Replay decorator messages NEVER carry `removed: true` — only live entries
 * are replayed; deleted entries are already absent from the cache.
 *
 * Called immediately after every `replayPendingUiRequests` site so the full
 * replay ordering is:
 *
 *   asset_register batch → events → pending UI requests → ui_modules_list → ui_data_list → ext_ui_decorator
 *
 * Exported so unit tests can drive it without standing up a full subscribe
 * pipeline. See changes: add-extension-ui-modal, add-extension-ui-decorations.
 */
export function replayUiState(
  ws: WebSocket,
  sessionId: string,
  ctx: Pick<BrowserHandlerContext, "sessionManager" | "sendTo" | "btwRelay" | "breakdownRelay">,
): void {
  const { sessionManager, sendTo } = ctx;
  // Late subscriber: the relay's cached side-thread state (with deltas already
  // applied) follows the event replay and wins over a replayed `btw_state`.
  // See change: add-btw-side-thread (D8).
  ctx.btwRelay?.replayTo(sessionId, (m) => sendTo(ws, m));
  ctx.breakdownRelay?.replayTo(sessionId, (m) => sendTo(ws, m));
  const session = sessionManager.get(sessionId);
  if (!session) return;
  if (session.uiModules && session.uiModules.length > 0) {
    sendTo(ws, { type: "ui_modules_list", sessionId, modules: session.uiModules } as any);
  }
  if (session.uiDataMap) {
    for (const [event, items] of Object.entries(session.uiDataMap)) {
      sendTo(ws, { type: "ui_data_list", sessionId, event, items } as any);
    }
  }
  if (session.uiDecorators) {
    for (const descriptor of Object.values(session.uiDecorators)) {
      sendTo(ws, { type: "ext_ui_decorator", sessionId, descriptor } as any);
    }
  }

  // Replay cached plugin intents for this session (per-session AND global).
  // See change: adopt-server-driven-intent-rendering.
  for (const entry of pluginIntentCache.getForSession(sessionId)) {
    sendTo(ws, {
      type: "plugin_intents",
      pluginId: entry.pluginId,
      sessionId: entry.sessionId,
      slot: entry.slot,
      intent: entry.intent,
    } as any);
  }
  // Also replay global (sessionId === null) intents.
  for (const entry of pluginIntentCache.getForSession(null)) {
    sendTo(ws, {
      type: "plugin_intents",
      pluginId: entry.pluginId,
      sessionId: null,
      slot: entry.slot,
      intent: entry.intent,
    } as any);
  }
}

/**
 * Replay the per-session image asset registry to a single browser. Sends one
 * `asset_register` message per `(hash, { data, mimeType })` entry in
 * `Session.assets`. Called BEFORE `sendEventBatches` so any `pi-asset:<hash>`
 * tokens in replayed `message_update` / `message_end` events have their
 * referent in the client's session map by the time they're reduced.
 *
 * See change: chat-markdown-local-images-and-math.
 */
export function replaySessionAssets(
  ws: WebSocket,
  sessionId: string,
  ctx: Pick<BrowserHandlerContext, "sessionManager" | "sendTo">,
): void {
  const { sessionManager, sendTo } = ctx;
  const session = sessionManager.get(sessionId);
  if (!session?.assets) return;
  for (const [hash, asset] of Object.entries(session.assets)) {
    if (!asset || typeof asset.data !== "string" || typeof asset.mimeType !== "string") continue;
    sendTo(ws, {
      type: "asset_register",
      sessionId,
      hash,
      mimeType: asset.mimeType,
      data: asset.data,
    } as any);
  }
}

/**
 * Serve one `history_backfill`. Reads ONLY the in-memory store — never the
 * session file on disk (serving backfill from disk is an explicit Non-Goal).
 *
 * EXACTLY ONE `history_backfill_result` leaves this function on every path,
 * including every refusal. A dropped request would strand the client with a
 * pending divider and no retry path.
 * See change: lazy-load-session-history (D6, D7, D9).
 */
export async function handleHistoryBackfill(
  msg: Extract<BrowserToServerMessage, { type: "history_backfill" }>,
  subs: Set<string>,
  ctx: BrowserHandlerContext,
): Promise<void> {
  const { ws, eventStore, sessionManager, sendTo } = ctx;
  const sessionId = msg.sessionId;
  const refuse = (error: NonNullable<HistoryBackfillResultMessage["error"]>): void => {
    sendTo(ws, {
      type: "history_backfill_result",
      sessionId,
      events: [],
      servedFrom: 0,
      servedTo: 0,
      remainingGapCount: 0,
      error,
    });
  };

  // Refuse an unsubscribed session WITHOUT touching the store.
  if (!subs.has(sessionId)) return refuse("not_subscribed");
  const gap = gapMapFor(ws).get(sessionId);
  if (!gap || gap.tailMinSeq <= 0) return refuse("out_of_range");
  // Single-flight: a second request is REFUSED, not queued, so scroll-spam
  // cannot stack serialize+send work.
  if (gap.inFlight) return refuse("in_flight");

  const requestedFrom = Math.floor(msg.fromSeq);
  const requestedTo = Math.floor(msg.toSeq);
  if (!Number.isFinite(requestedFrom) || !Number.isFinite(requestedTo) || requestedTo < requestedFrom) {
    return refuse("out_of_range");
  }
  // Clamp into the gap the client was actually told about.
  const from = Math.max(requestedFrom, gap.headMaxSeq + 1);
  const to = Math.min(requestedTo, gap.tailMinSeq - 1);
  if (to < from) return refuse("out_of_range");
  /**
   * Request ORIENTATION, decided on the gap-clamped bounds and BEFORE the
   * count-capped read. It selects both the edge to snap and WHICH read
   * enforces the event cap: the tail-anchored path reads
   * `getEventsEndingAt` (newest N), the head-anchored path takes the first N
   * of the range read. The cap moves no bound on the wire — adjacency is
   * decided by the requested bounds and preserved by the read's selection.
   * See change: fix-lazy-history-backfill-ux (D4, D4a),
   * fix-history-backfill-holey-store (D1, D3).
   */
  const tailAnchored = to === gap.tailMinSeq - 1;
  // No seq-span clamp: the cap is applied by the READ below as an event count
  // (D1). A seq clamp on a holey store caps how far a request reaches while
  // delivering almost nothing — the live bug.

  const generation = gap.generation;
  gap.inFlight = true;
  try {
    /**
     * The COUNT cap is enforced by the read, per orientation (D3). The
     * tail-anchored path — the only one with a shipped caller — selects the
     * highest-seq events in the clamped range via the count-bounded store
     * read, so a sparse gap of ANY seq width is served whole and a dense one
     * costs O(log n + cap), never a materialization of the whole gap.
     * Head-anchored is legacy (no shipped client sends it): it reads the
     * clamped range and takes the FIRST N, keeping its adjacency on the head
     * edge.
     */
    const raw = tailAnchored
      ? eventStore.getEventsEndingAt(sessionId, from, to, MAX_BACKFILL_EVENTS)
      : eventStore.getEventsRange(sessionId, from, to).slice(0, MAX_BACKFILL_EVENTS);
    /**
     * Snap the slice's GAP-FACING edge — the lower edge for a tail-anchored
     * request, the upper edge for a head-anchored one. Orientation, not a
     * hardcoded side, so a legacy head-first client stays correct.
     *
     * The value is not "this slice has no orphan": within `[from, to]` a
     * dangling `tool_execution_start`'s end is always ABOVE `to`, so the lower
     * cut can only ever produce orphan ENDS. What a clean lower cut buys is the
     * NEXT slice's top seam, which is exactly this cut minus one.
     *
     * A snap may only SHRINK, and never to empty: an empty `events` array is
     * the client's termination signal, so an over-eager snap would silently
     * strand the gap. No boundary within `SNAP_LOOKUP` → serve the raw cut.
     * See change: fix-lazy-history-backfill-ux (D4).
     */
    let slice = raw;
    /**
     * The served lower bound is the lowest SELECTED seq — the read's choice,
     * never the requested `from`. Under a count read the selection starts
     * ABOVE `from` whenever the range holds more than the cap, so crediting
     * `from` would report a gap of zero having served only the newest N —
     * silently dropping every older gap event. The snap may then raise it
     * further; compaction may later empty the DELIVERY, but the credit is
     * fixed here, BEFORE compaction, so an empty delivery still retreats the
     * tail and the walk cannot livelock.
     * See change: fix-history-backfill-holey-store (D3, D5).
     */
    let servedFrom = raw.length > 0 ? raw[0].seq : from;
    let servedTo = to;
    if (!tailAnchored && slice.length > 0) {
      // Head-anchored count cut: the truthful upper bound is the last selected
      // seq, so crediting the head never advances it past unserved events.
      servedTo = slice[slice.length - 1].seq;
    }
    if (raw.length > 1) {
      if (tailAnchored) {
        const cut = snapLowerEdgeForward(raw, 0);
        if (cut > 0 && cut < raw.length) {
          slice = raw.slice(cut);
          servedFrom = slice[0].seq;
        }
      } else {
        const cut = snapUpperEdgeBack(raw, raw.length);
        if (cut > 0 && cut < raw.length) {
          slice = raw.slice(0, cut);
          servedTo = slice[slice.length - 1].seq;
        }
      }
    }
    // Yield once before responding. The generation is re-checked AFTER this
    // point, which is what makes an unsubscribe/re-subscribe racing a backfill
    // observable rather than a silent overlap.
    await new Promise<void>((r) => setImmediate(r));

    const current = gapMapFor(ws).get(sessionId);
    if (!subs.has(sessionId) || !current || current.generation !== generation) {
      return refuse("stale_generation");
    }

    // Compact against the FULL stream's supersession boundary (D7). For a gap
    // slice a later `message_end` ALWAYS exists outside it (in the tail), so
    // the entire slice is superseded: pass `slice.length`. Deriving the
    // boundary from the slice would keep updates whose `message_end` lives in
    // the already-delivered tail, rendering stale snapshots over a closed
    // message; skipping compaction is strictly worse still — the store retains
    // every cumulative snapshot, so an un-compacted slice serves ALL of them.
    const compacted = compactEventsForReplay(slice, slice.length);

    /**
     * Credit the abutting edge, from the POST-SNAP served bounds. The gap is
     * symmetric: a tail-adjacent range retreats `tailMinSeq`, a head-adjacent
     * one advances `headMaxSeq`. This is what terminates the client's loop.
     *
     * ONLY when the served range genuinely abuts. The bounds are clamped INTO
     * the gap, so a client is free to ask for a range floating in its middle;
     * moving an edge past a range that was never served would permanently
     * orphan everything beyond it, with the client's own stop rule none the
     * wiser. The server must not trust the client to walk from an edge.
     *
     * Crediting is EXCLUSIVE and the final short request can abut both edges at
     * once, so the order is a real decision: credit the TAIL, keeping one
     * consistent direction of travel.
     * See change: fix-lazy-history-backfill-ux (D1, D1a, D4).
     */
    const tailAdjacent = servedTo === current.tailMinSeq - 1;
    // `hasHead` gates the head credit. Without it a head-free window credits a
    // head that does not exist on the final slice of an untrimmed gap
    // (`from === 1`, `headMaxSeq === 0`). Tail wins when a range abuts both.
    // See change: add-tail-only-replay-window (D4).
    const headAdjacent = current.hasHead && servedFrom === current.headMaxSeq + 1;
    if (tailAdjacent) current.tailMinSeq = servedFrom;
    else if (headAdjacent) current.headMaxSeq = servedTo;
    // Truthful count of what the store STILL HOLDS inside the gap — never the
    // seq distance, which overstates a middle-trimmed store.
    // COUNT-only: the slice was allocated purely to read `.length`, and in
    // `tail-only` `headMaxSeq` stays 0 by design, so that slice was the whole
    // remaining gap on EVERY step of the walk.
    // See change: add-tail-only-replay-window.
    const remainingGapCount = eventStore.countEventsRange(
      sessionId,
      current.headMaxSeq + 1,
      current.tailMinSeq - 1,
    );

    /**
     * Served top-level starts still open at SERVE time. Synchronous with the
     * `sendTo` below (no `await` in between), so an end stored before this
     * point excludes its id and one stored after it follows this result on the
     * wire. A relocated session never receives its ends here — omit.
     * See change: fix-backfill-elides-live-tools (D1).
     */
    const startIds: string[] = [];
    for (const { event } of compacted) {
      const d = event.data;
      if (
        event.eventType === "tool_execution_start" &&
        typeof d?.toolCallId === "string" &&
        !(typeof d.parentToolCallId === "string" && d.parentToolCallId !== "")
      ) {
        startIds.push(d.toolCallId);
      }
    }
    const openToolCallIds =
      startIds.length > 0 && sessionManager.get(sessionId)?.movedTo === undefined
        ? findBackfillOpenToolCalls(startIds, eventStore.getEvents(sessionId, servedFrom))
        : undefined;

    sendTo(ws, {
      type: "history_backfill_result",
      sessionId,
      events: compacted.map((e) => ({ seq: e.seq, event: truncateToolResultForReplay(e.event) })),
      servedFrom,
      servedTo,
      remainingGapCount,
      ...(openToolCallIds ? { openToolCallIds } : {}),
    });
  } finally {
    const latch = gapMapFor(ws).get(sessionId);
    if (latch && latch.generation === generation) latch.inFlight = false;
  }
}

export function handleSubscribe(
  msg: Extract<BrowserToServerMessage, { type: "subscribe" }>,
  subs: Set<string>,
  ctx: BrowserHandlerContext,
): void {
  const { ws, sessionManager, eventStore, directoryService, piGateway, sendTo, broadcast, getSubscribers, replayPendingUiRequests, replayNotifyLog, markReplaying, clearReplaying } = ctx;
  // A programmatically constructed server must not silently stay unlimited:
  // fall back to the shared DEFAULT, not to 0.
  // See change: fix-lazy-history-backfill-ux (D7).
  const maxReplayEvents = ctx.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents;
  const replayWindowMode = ctx.replayWindowMode ?? DEFAULT_MEMORY_LIMITS.replayWindowMode;
  subs.add(msg.sessionId);
  // Every subscribe starts a new generation; any backfill still in flight from
  // the previous one now completes stale (D9).
  bumpSubscriptionGeneration(ws, msg.sessionId);

  // Request metadata from the extension so commands/flows/models arrive
  // while the browser is actually subscribed (responses use sendToSubscribers).
  piGateway.sendToSession(msg.sessionId, { type: "request_commands", sessionId: msg.sessionId });
  piGateway.sendToSession(msg.sessionId, { type: "request_models", sessionId: msg.sessionId });
  // Throttled package model refresh; never awaited. See change: refresh-session-models-on-provider-change (D4).
  maybeSharedPackageRefresh();
  // See change: replace-hardcoded-provider-lists.
  piGateway.sendToSession(msg.sessionId, { type: "request_providers", sessionId: msg.sessionId });

  /**
   * Replay is fire-and-forget from this sync handler, so a rejection had no
   * owner. Handling it here is not just logging: `markReplaying` suppresses
   * live events for this socket, so a replay that dies mid-flight would leave
   * the session permanently muted. Clear the flag with `lastReplayedSeq = 0` —
   * no catch-up is claimable when we cannot know how far the replay got.
   * See change: cleanup-async-semantics-server-extension (design D1).
   */
  const onReplayFailed = (err: unknown): void => {
    clearReplaying(ws, msg.sessionId, 0);
    console.error(`[replay] event replay failed for ${msg.sessionId}:`, err);
  };

  if (eventStore.hasEvents(msg.sessionId)) {
    const replay = ownReplay(ws, msg.sessionId);
    // An unsubscribe stops the replay too. It keeps the ownership until it
    // notices, so a quick re-subscribe still counts as a takeover.
    const stopped = () => replay.isStale() || !subs.has(msg.sessionId);
    /** After the last batch. A superseded replay leaves the mute to its successor. */
    const finishReplay = (lastSent: number): void => {
      if (replay.isStale()) return;
      const unsubscribed = stopped();
      replay.done();
      clearReplaying(ws, msg.sessionId, unsubscribed ? 0 : lastSent);
      if (unsubscribed) return;
      replayPendingUiRequests(ws, msg.sessionId);
      replayNotifyLog(ws, msg.sessionId);
      replayUiState(ws, msg.sessionId, ctx);
    };
    const failReplay = (err: unknown): void => {
      if (replay.isStale()) return;
      replay.done();
      onReplayFailed(err);
    };
    // What the client holds is unknown after a takeover: replay everything.
    const lastSeq = replay.tookOver ? 0 : (msg.lastSeq ?? 0);
    const maxSeq = eventStore.getMaxSeq(msg.sessionId);

    // Stale lastSeq: client has higher seq than server (e.g. server restarted)
    if (lastSeq > 0 && lastSeq > maxSeq) {
      /**
       * The call-site `session_state_reset` that used to sit here is GONE, per
       * D3: the reset now lives inside `sendEventBatches`, keyed on
       * `replayWindow !== null`, so the callee that KNOWS a window applied is
       * the one that announces it.
       *
       * This path is unconditionally a full replay from seq 1, so both shapes
       * stay observably equivalent at the CLIENT:
       *   - windowed   → `sendEventBatches` emits the reset before
       *     `history_window`, exactly as before (and now exactly once, not
       *     twice).
       *   - unwindowed → no reset frame, and none is needed: the batch starts
       *     at seq 1 and the reducer's `firstSeq === 1` rule wipes transcript
       *     state on arrival.
       *
       * The wire frame therefore disappears only in the unwindowed stale-
       * `lastSeq` case; `subscription-handler.test.ts` is updated to match.
       * See change: add-tail-only-replay-window (D3, task 2.11).
       */
      // Full replay from seq 1
      const events = eventStore.getEvents(msg.sessionId, 1);
      // Replay asset registry BEFORE events so pi-asset:<hash> tokens in
      // message_update / message_end resolve on first reduce.
      // See change: chat-markdown-local-images-and-math.
      replaySessionAssets(ws, msg.sessionId, ctx);
      markReplaying(ws, msg.sessionId);
      // Stale lastSeq is ALWAYS a full stream — window it (D1).
      sendEventBatches(ws, msg.sessionId, events, sendTo, maxReplayEvents, replayWindowMode, stopped)
        .then(finishReplay)
        .catch(failReplay);
    } else {
      const events = eventStore.getEvents(msg.sessionId, lastSeq + 1);
      /**
       * This branch is DUAL-PURPOSE: `lastSeq = msg.lastSeq ?? 0`, so a browser
       * reload with no cached seq against a still-warm server lands here with
       * `getEvents(sessionId, 1)` — the entire stream. Windowing is therefore
       * keyed on CONTENT (is this a full stream?), never on call site: keying
       * on the site would make `maxReplayEvents` a no-op for warm reloads, the
       * dominant reopen path and the primary case this change targets.
       *
       * A genuine delta (`lastSeq > 0`) is never windowed — that would punch a
       * seq gap between what the client holds and what it receives.
       * See change: lazy-load-session-history (D1).
       */
      const fullStreamLimit = lastSeq === 0 ? maxReplayEvents : 0;
      /**
       * The guard that used to sit here is GONE: it keyed on the UNCOMPACTED
       * `events.length` while the window is computed on the COMPACTED array,
       * so it could reset for a stream that then turned out to fit. The reset
       * now lives inside `sendEventBatches`, keyed on `replayWindow !== null`.
       * A stream over the limit uncompacted but under it compacted therefore
       * no longer resets — and does not need to, because that replay starts at
       * seq 1 and the reducer's `firstSeq === 1` rule handles it.
       * See change: add-tail-only-replay-window (D3).
       */
      // Replay asset registry on every subscribe (delta or full). Cheap when
      // empty; assets already known to the client are simply re-overwritten
      // with identical bytes. See change: chat-markdown-local-images-and-math.
      replaySessionAssets(ws, msg.sessionId, ctx);
      // Suppress live events during paginated replay to prevent out-of-order
      // delivery. The client's `event_replay` reset rule (firstSeq <= maxSeq)
      // misfires if a live `event` arrives between batches and bumps maxSeq
      // past the next batch's firstSeq — wiping state to a fresh build of
      // only the last batch. Suppression+catch-up via clearReplaying preserves
      // ordering for both cold (lastSeq=0) and warm (lastSeq>0) subscribes.
      // See change: fix-cold-subscribe-replay-interleave.
      if (events.length > 0) {
        markReplaying(ws, msg.sessionId);
        sendEventBatches(ws, msg.sessionId, events, sendTo, fullStreamLimit, replayWindowMode, stopped, replay.tookOver)
          .then(finishReplay)
          .catch(failReplay);
      } else {
        replay.done();
        sendEventBatches(ws, msg.sessionId, events, sendTo)
          .then(() => {
            replayPendingUiRequests(ws, msg.sessionId);
            replayNotifyLog(ws, msg.sessionId);
            replayUiState(ws, msg.sessionId, ctx);
          })
          .catch(onReplayFailed);
      }
    }
  } else if (ctx.replayState?.controller.replayingSessions.has(msg.sessionId)) {
    // A bridge is replaying this session and nothing is stored yet: do NOT
    // hydrate from disk (it would race the replay, and a session without a
    // `sessionFile` would be reported unavailable). The exit flush serves us.
    // See change: fix-large-session-resume-replay (D6).
    waitForBridgeReplay(ws, msg.sessionId, ctx, { prime: true });
  } else if (directoryService) {
    const session = sessionManager.get(msg.sessionId);
    // Archived sessions are non-resident: resolve the transcript file from the
    // archive index by id. The client NEVER supplies a path, so this is the
    // only way to open one read-only. See change: archive-sessions-lazy-load.
    const archived = ctx.sessionArchive?.getById(msg.sessionId);
    const sessionFile = session?.sessionFile ?? archived?.sessionFile;
    // A REMOTE-origin session's transcript is NOT on this filesystem. Its
    // recorded `sessionFile` is a path on another host, and two machines with
    // the same username produce the same path — so hydrating from it would
    // serve an unrelated local transcript as the remote session's own (#E15).
    // It hydrates from what this dashboard retained instead, which is also the
    // only way its history predating the attach can render at all.
    //
    // Origin falls back to the ARCHIVE row: an archived session is non-resident,
    // so `sessionManager.get` misses and an origin read only off `session` would
    // silently treat every archived remote session as local — reopening #E15 on
    // exactly the sessions most likely to need the retained read, since their
    // origin host is long gone.
    // See change: serve-retained-remote-transcripts (task 2.1).
    const origin = originOf(session ?? { originDeviceId: archived?.originDeviceId });
    const hydrationSource = chooseHydrationSource({
      origin,
      sessionFile,
      hasRetentionStore: ctx.remoteTranscriptStore !== undefined,
    });
    /** Set only on the retained path; drives the session's `retainedTranscript` meta. */
    let retainedState: RetainedTranscriptState | undefined;
    if (hydrationSource !== "none") {
      sendTo(ws, {
        type: "event_replay",
        sessionId: msg.sessionId,
        events: [],
        isLast: false,
      });
      // Hydration heartbeat: re-emit the empty non-terminal marker to every live
      // subscriber while the disk parse is in flight, so a parse longer than the
      // client's hydration ceiling does not surface a false empty state. Stopped
      // in every exit path of the load promise via `stopHeartbeat`.
      // See change: fix-history-loading-false-empty-flash.
      let heartbeat: ReturnType<typeof setInterval> | null = setInterval(() => {
        for (const sub of getSubscribers(msg.sessionId)) {
          if (sub.readyState === sub.OPEN) {
            sendTo(sub, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: false });
          }
        }
      }, HYDRATE_HEARTBEAT_MS);
      const stopHeartbeat = () => {
        if (heartbeat !== null) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      };
      // Leader/follower coalescing (D4). A subscribe arriving while a retained
      // hydration is in flight starts NO hydration of its own: it keeps its
      // heartbeat and emits nothing. The leader's completion loop replays to
      // `getSubscribers(sessionId)`, and this socket joined that set at the top
      // of this handler — so it receives the full replay (or the leader's
      // `dataUnavailable` broadcast) without a terminal empty frame of its own,
      // which is exactly the false empty state the spec forbids.
      if (hydrationSource === "retained") {
        const leader = retainedHydrations.get(msg.sessionId);
        if (leader) {
          leader.onSettled.add(() => {
            stopHeartbeat();
            // The leader may never have replayed to this socket: its fan-out
            // drains the live subscriber set, so a socket arriving DURING the
            // drain can be missed, and a CANCELLED leader ingests nothing and
            // replays to nobody. Both would leave this subscriber with a
            // stopped heartbeat, no history, and no terminal frame.
            if (leader.replayed.has(ws)) return;
            if (!subs.has(msg.sessionId)) return; // unsubscribed while waiting
            // Re-drive the subscribe. The leader deletes the entry BEFORE
            // running these callbacks, so this becomes the new leader: the warm
            // path when the transcript is now in the store, a real hydration
            // otherwise. Bounded — a later cancel finds this socket gone from
            // `subs`, and a plain failure takes the terminal-frame branch.
            handleSubscribe(msg, subs, ctx);
          });
          return;
        }
      }

      // Registered BEFORE the load promise is created, so a subscribe landing
      // in the same macrotask window already sees a leader.
      const followerSettlers = new Set<() => void>();
      // Sockets this hydration's fan-out has replayed to. Recorded so a
      // follower can tell "the leader covered me" from "I still need a replay".
      const replayedSockets = new WeakSet<WebSocket>();
      if (hydrationSource === "retained") {
        retainedHydrations.set(msg.sessionId, {
          onSettled: followerSettlers,
          replayed: replayedSockets,
        });
      }
      // A register that lands while this load is running (or resolved but not
      // yet inserted) supersedes it. See change: fix-large-session-resume-replay (D6).
      const hydration = ctx.replayState?.hydration;
      const generation = hydration?.generation(msg.sessionId) ?? 0;
      const superseded = (): boolean => hydration !== undefined && hydration.generation(msg.sessionId) !== generation;
      // The retained read is async now, so it is handed to the same promise
      // chain the disk path uses rather than forking the ~60 lines of
      // ingest/broadcast below.
      const loaded: Promise<LoadResultLike> =
        hydrationSource === "retained"
          ? readRetainedTranscript(
              // Non-null by construction: `chooseHydrationSource` only answers
              // "retained" when the store is present.
              ctx.remoteTranscriptStore as NonNullable<typeof ctx.remoteTranscriptStore>,
              directoryService,
              msg.sessionId,
              knownContextWindow(session),
            ).then((read) => {
              // A cancel takes the silent exit the local path takes — the
              // `error === "cancelled"` branch below — rather than being folded
              // into a successful empty hydration, which would stamp
              // `retainedTranscript` after the last subscriber left.
              if (read.cancelled) return { success: false, events: [], error: "cancelled" };
              retainedState = read.state;
              return { success: true, events: read.events, entryCount: read.entryCount, leafEntryId: read.leafEntryId };
            })
          : directoryService.loadSessionEvents(msg.sessionId, sessionFile as string, knownContextWindow(session));
      loaded.then(async (result) => {
        stopHeartbeat();
        if (superseded()) {
          // Drop the result before it is inserted. The bridge replay is now the
          // only source: keep this socket waiting for its exit flush.
          if (ctx.replayState?.controller.replayingSessions.has(msg.sessionId)) {
            if (subs.has(msg.sessionId)) waitForBridgeReplay(ws, msg.sessionId, ctx, { prime: false });
          } else if (!eventStore.hasEvents(msg.sessionId)) {
            sendTo(ws, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: true });
            ctx.btwRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
            ctx.breakdownRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
          }
          return;
        }
        if (result.success) {
          // Hydration admits full-resolution inline images straight from the
          // transcript, so it needs the SAME two-phase strip as the live path.
          // Without it a reload resurrects the original bug: the event blows
          // the per-event ceiling, collapses to {__truncated}, and the user's
          // message row disappears on every replay.
          // See change: fit-attachments-for-display (task 5.2, test-plan #E9).
          const pendingAttachments: PendingAttachment[] = [];
          for (const evt of result.events) {
            // Strip UNCONDITIONALLY. Gating this on the pool meant a host
            // without one hydrated full-resolution events — the exact bug the
            // comment above describes. The bound must not depend on whether a
            // fitter happens to be configured; placeholders are settled below
            // either way.
            const prepared = prepareEventForIngest(evt);
            pendingAttachments.push(...prepared.pending);
            eventStore.insertEvent(msg.sessionId, prepared.event);
          }
          // Fingerprint of what was just stored, so a later register of the same
          // branch can skip the wipe. None when the leaf is unknown.
          if (hydration) {
            hydration.markHydrated(
              msg.sessionId,
              result.entryCount !== undefined && result.leafEntryId !== undefined
                ? {
                    entryCount: result.entryCount,
                    leafEntryId: result.leafEntryId,
                    storeMaxSeq: eventStore.getMaxSeq(msg.sessionId),
                  }
                : undefined,
            );
          }
          // Replayed windows are derived, never facts: tokens and cost apply, the window (and its
          // source/binding) is left to the register/registry paths.
          // See change: authoritative-context-window (design D6).
          const { contextWindow: _replayedWindow, ...statsUpdates } = extractStatsFromEvents(result.events) ?? {};
          const metaUpdates: Record<string, unknown> = {
            dataUnavailable: false,
            ...statsUpdates,
            // Only a retained hydration can say anything here, and it always
            // says something — including `absent`, which clears a stale
            // `incomplete` once a later transfer finishes.
            // See change: serve-retained-remote-transcripts (task 2.2).
            ...(retainedState ? { retainedTranscript: retainedState } : {}),
          };
          sessionManager.update(msg.sessionId, metaUpdates);
          broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: metaUpdates });
          const stored = eventStore.getEvents(msg.sessionId, 1);
          // Mute live events for every subscriber until its replay is out: the
          // sends below may wait, and a live event sent first would be wiped by
          // the replay. `clearReplaying` catches up. See change: reduce-live-stream-bandwidth.
          const targets = getSubscribers(msg.sessionId).map((sub) => {
            markReplaying(sub, msg.sessionId);
            return { sub, replay: ownReplay(sub, msg.sessionId) };
          });
          const release = ({ sub, replay }: (typeof targets)[number], lastSent: number): void => {
            if (replay.isStale()) return;
            replay.done();
            clearReplaying(sub, msg.sessionId, lastSent);
          };
          for (const target of targets) {
            const { sub, replay } = target;
            // Recorded BEFORE the send so a follower arriving while this fan-out
            // awaits knows it was covered and must not replay again.
            replayedSockets.add(sub);
            // Asset registry first — see change: chat-markdown-local-images-and-math.
            replaySessionAssets(sub, msg.sessionId, ctx);
            // Cold hydration is ALWAYS a full stream — window it (D1). The
            // `history_window` message is emitted per subscriber inside this
            // loop by `sendEventBatches` itself.
            const unsubscribed = () => !getSubscribers(msg.sessionId).includes(sub);
            const isStale = () => superseded() || replay.isStale() || unsubscribed();
            const lastSent = await sendEventBatches(sub, msg.sessionId, stored, sendTo, maxReplayEvents, replayWindowMode, isStale).catch(
              (err) => {
                for (const t of targets) release(t, 0);
                throw err;
              },
            );
            // A register superseded the fan-out: stop; the exit flush serves everyone.
            if (superseded()) break;
            // Another sender took this socket's stream over.
            if (replay.isStale()) continue;
            if (unsubscribed()) {
              release(target, 0);
              continue;
            }
            release(target, lastSent);
            replayPendingUiRequests(sub, msg.sessionId);
            replayNotifyLog(sub, msg.sessionId);
            replayUiState(sub, msg.sessionId, ctx);
          }
          // Only after a `break`: the subscribers that were not served.
          for (const target of targets) release(target, 0);
          // Fit AFTER the batches are on the wire: the rows (with their
          // placeholders) render immediately and each image swaps in as its
          // derivative lands, so hydration is never blocked on a resize.
          // Detached — a fit failure can only degrade an attachment.
          if (pendingAttachments.length > 0) {
            // With no pool, stand in one that answers nothing: the resolver
            // settles every unanswered placeholder to an explicit failed state,
            // so a row can never keep a placeholder that no one will resolve.
            const pool = ctx.fitWorkerPool ?? {
              fit: async () => ({ jobId: 0, results: [] }),
              dispose: async () => {},
              inFlight: () => 0,
            };
            void createAttachmentResolver({
              eventStore,
              fitWorkerPool: pool,
              emit: (sessionId, seq, event) => {
                for (const sub of getSubscribers(sessionId)) {
                  if (sub.readyState === sub.OPEN) {
                    sendTo(sub, { type: "event", sessionId, seq, event });
                  }
                }
              },
            })
              .resolve(msg.sessionId, pendingAttachments)
              // Detached: `resolve` guards the fit, but not its publish calls.
              // An escaping rejection here would be unhandled and take the
              // process down, so hydration degrades the attachment instead.
              .catch((err) => {
                console.error(`[attachments] hydration resolve failed for ${msg.sessionId}:`, err);
              });
          }
        } else if (result.error === "cancelled") {
          // The load was cancelled because the subscriber left before it
          // resolved. Do NOT mark the session dataUnavailable or replay to a
          // gone ws — the session is fine, the work was just abandoned.
          // See change: offload-session-events-load-to-worker.
        } else {
          sendTo(ws, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: true });
          ctx.btwRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
          ctx.breakdownRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
          sessionManager.update(msg.sessionId, { dataUnavailable: true });
          broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: { dataUnavailable: true } });
        }
      }).catch(() => {
        stopHeartbeat();
        sendTo(ws, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: true });
        ctx.btwRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
        ctx.breakdownRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
        sessionManager.update(msg.sessionId, { dataUnavailable: true });
        broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: { dataUnavailable: true } });
      }).finally(() => {
        // The `finally`, not the success path: a leaked entry would wedge every
        // later subscribe to this session, and a failed hydration must still
        // release its followers. Delete BEFORE settling them, so a follower
        // that re-drives its subscribe becomes the new leader rather than
        // joining a hydration that is already over. See change:
        // offload-retained-transcript-replay (D4, X5).
        if (hydrationSource === "retained") {
          retainedHydrations.delete(msg.sessionId);
          for (const onSettled of followerSettlers) onSettled();
        }
      });
    } else {
      sendTo(ws, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: true });
      ctx.btwRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
      ctx.breakdownRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
      if (session) {
        sessionManager.update(msg.sessionId, { dataUnavailable: true });
        broadcast({ type: "session_updated", sessionId: msg.sessionId, updates: { dataUnavailable: true } });
      }
    }
  } else {
    sendTo(ws, { type: "event_replay", sessionId: msg.sessionId, events: [], isLast: true });
    ctx.btwRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
    ctx.breakdownRelay?.replayTo(msg.sessionId, (m) => sendTo(ws, m));
  }
}
