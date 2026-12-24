/**
 * In-memory per-session liveness the reload busy rule reads (design D1/D2/D4).
 *
 * Never persisted, never broadcast, never on `DashboardSession`. Fed by
 * `wireEvents` from three sources:
 *   - LIVE lifecycle events (`agent_start` / `agent_end` / `agent_settled`;
 *     replayed ones are skipped by the caller, like the `lastSettledAt` capture);
 *   - `session_heartbeat` (`agentRunning`, `settling`, `backgroundWork`,
 *     `sampledAt`), recorded even inside a replay window;
 *   - the bridge socket open/close the server observes.
 *
 * A server restart drops it all; the server-start rule of `busyReasons`
 * covers that window. See change: fix-reload-during-run.
 */
import type { BackgroundWorkEntry } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

export interface ReloadLiveness {
  /** The bridge has sent `settling` or `backgroundWork` at least once (D2: old bridges never do). */
  capable: boolean;
  /** `agent_end` seen without a later `agent_settled` / `agent_start` / heartbeat `settling:false`. */
  settling: boolean;
  /** Last reported background work (kept when a heartbeat omits the field). */
  backgroundWork: BackgroundWorkEntry[];
  /** Bridge clock of the last heartbeat's sample. */
  sampledAt?: number;
  /** Bridge clock (event timestamp) of the last LIVE `agent_settled`. */
  lastSettleTs?: number;
  /** Last known state, latest of heartbeat and live lifecycle event: agent running, settling or background work. */
  working: boolean;
  /** Server clock of the last observed bridge socket close; cleared on (re)connect. */
  closedAt?: number;
  /** The session had a registered headless PID when its socket closed. */
  headless?: boolean;
  /**
   * Server clock of the last (re)connect whose bridge has not yet reported idle or a
   * live lifecycle event. Register writes `status: "active"` whatever the agent does.
   */
  awaitingReportSince?: number;
  /** A bridge connection for the session was seen since this server started. */
  everConnected: boolean;
}

const liveness = new Map<string, ReloadLiveness>();

function entry(sessionId: string): ReloadLiveness {
  let e = liveness.get(sessionId);
  if (!e) {
    e = { capable: false, settling: false, backgroundWork: [], working: false, everConnected: false };
    liveness.set(sessionId, e);
  }
  return e;
}

/** True when any reported background work has a positive count. */
function hasBackgroundWork(work: readonly BackgroundWorkEntry[]): boolean {
  return work.some((w) => w.count > 0);
}

export function getReloadLiveness(sessionId: string): ReloadLiveness | undefined {
  return liveness.get(sessionId);
}

/**
 * A LIVE lifecycle event (caller skips replayed ones). `agent_end` opens the
 * settle gap; `agent_settled` and `agent_start` close it. `ts` is the event's
 * bridge timestamp.
 */
export function noteLiveLifecycle(sessionId: string, eventType: string, ts: number): void {
  if (eventType !== "agent_start" && eventType !== "agent_end" && eventType !== "agent_settled") return;
  const e = entry(sessionId);
  e.awaitingReportSince = undefined;
  if (eventType === "agent_start") {
    e.settling = false;
    e.working = true;
  } else if (eventType === "agent_end") {
    e.settling = true;
    e.working = true;
  } else {
    e.settling = false;
    e.lastSettleTs = ts;
    e.working = hasBackgroundWork(e.backgroundWork);
  }
}

function sanitizeWork(raw: unknown): BackgroundWorkEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: BackgroundWorkEntry[] = [];
  for (const w of raw) {
    const r = w as { kind?: unknown; count?: unknown; label?: unknown } | null;
    if (!r || typeof r.kind !== "string" || typeof r.count !== "number" || !Number.isFinite(r.count)) continue;
    out.push({ kind: r.kind, count: r.count, ...(typeof r.label === "string" ? { label: r.label } : {}) });
  }
  return out;
}

/**
 * A `session_heartbeat`. Field-absent keeps the stored value; `settling:false`
 * clears the event-derived flag. Values arrive off a socket, so only real
 * booleans / arrays / finite numbers count.
 */
export function noteHeartbeat(
  sessionId: string,
  msg: { agentRunning?: unknown; settling?: unknown; backgroundWork?: unknown; sampledAt?: unknown },
): void {
  const e = entry(sessionId);
  if (typeof msg.settling === "boolean") {
    e.capable = true;
    e.settling = msg.settling;
  }
  const work = sanitizeWork(msg.backgroundWork);
  if (work) {
    e.capable = true;
    e.backgroundWork = work;
  }
  if (typeof msg.sampledAt === "number" && Number.isFinite(msg.sampledAt)) e.sampledAt = msg.sampledAt;
  // Only an idle report ends the wait: a running one is not turned into `streaming`
  // while history replays, so the live `agent_start` (sent after replay) ends it.
  if (msg.agentRunning === false) e.awaitingReportSince = undefined;
  if (typeof msg.agentRunning === "boolean") {
    e.working = msg.agentRunning || e.settling || hasBackgroundWork(e.backgroundWork);
  } else if (work || typeof msg.settling === "boolean") {
    e.working = e.working || e.settling || hasBackgroundWork(e.backgroundWork);
  }
}

/** A bridge socket for the session is (re)connected. */
export function noteBridgeConnected(sessionId: string, now: number): void {
  const e = entry(sessionId);
  e.everConnected = true;
  e.closedAt = undefined;
  e.awaitingReportSince = now;
}

/** The server observed the session's bridge socket close. */
export function noteBridgeClosed(sessionId: string, now: number, headless: boolean): void {
  const e = entry(sessionId);
  e.everConnected = true;
  e.closedAt = now;
  e.headless = headless;
  // Dropped before it reported: its state is unknown, so assume it was working.
  if (e.awaitingReportSince !== undefined) e.working = true;
}

/** Test-only. */
export function _resetReloadLiveness(): void {
  liveness.clear();
}

/** Test-only: seed a record. */
export function _setReloadLiveness(sessionId: string, value: Partial<ReloadLiveness>): void {
  Object.assign(entry(sessionId), value);
}
