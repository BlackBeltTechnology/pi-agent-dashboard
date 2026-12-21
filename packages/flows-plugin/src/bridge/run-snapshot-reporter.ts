/**
 * Reports the run pi-flows is executing in THIS pi process as one
 * `flow:run-snapshot` (forwarded as `flow_run_snapshot`), so a live run
 * reattaches after a dashboard restart, a refresh or a windowed replay whose
 * tail lost the run's `flow_started`.
 *
 * - Tracking: `flow:flow-started` with a `runId` marks the run active;
 *   `flow:complete` with the same `runId`, or `session_shutdown`, clears it. A
 *   rejection (no `runId`) leaves it alone. A replayed or phantom run is never
 *   active here, so it is never reported.
 * - Entries: `ctx.sessionManager` captured on `session_start`.
 * - Report: each `dashboard-flows:report-files` ask schedules a 300 ms
 *   debounced build that re-checks the active run, scans the session entries
 *   backwards to its `flow_started`, folds only its `flow-event` records,
 *   serializes, trims to the byte budget and emits. Never throws.
 *
 * - Background work: while a run is active the reporter answers the neutral
 *   `dashboard:background-work` probe with `{kind:"flow",count:1,label:<flowName>}`
 *   (push, nothing when idle) and emits `dashboard:background-work-changed` on run
 *   start and end, so the core heartbeat reports it.
 *
 * See change: fix-flow-reattach-per-run-state (D3, D4), fix-reload-during-run (D3).
 */
import { BACKGROUND_WORK_CHANGED, BACKGROUND_WORK_PROBE } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { FLOW_FILES_REQUEST_EVENT } from "../flow-files-contract.js";
import { reduceFlowEvent } from "../flow-reducer.js";
import { type RunSnapshotData, serializeFlowState, trimToBudget } from "../flow-state-serialize.js";
import type { FlowState } from "../types.js";

/** pi bus channel the bridge emits a run snapshot on. */
export const RUN_SNAPSHOT_CHANNEL = "flow:run-snapshot";
const DEBOUNCE_MS = 300;
const FLOW_EVENT_ENTRY = "flow-event";

interface SessionEntryLike {
  type?: unknown;
  customType?: unknown;
  data?: unknown;
  timestamp?: unknown;
}
interface SessionManagerLike {
  getEntries(): readonly SessionEntryLike[];
}
interface PiEvents {
  on(name: string, fn: (data: unknown) => void): unknown;
  emit(name: string, data: unknown): unknown;
}
interface PiLike {
  events?: PiEvents;
  on?: (name: string, fn: (event: unknown, ctx: unknown) => void) => unknown;
}

interface FlowRecord {
  seq: number;
  eventType: string;
  data: Record<string, unknown>;
}

function flowRecord(entry: SessionEntryLike): FlowRecord | undefined {
  if (entry?.type !== "custom" || entry.customType !== FLOW_EVENT_ENTRY) return undefined;
  const rec = entry.data as { seq?: unknown; eventType?: unknown; data?: unknown } | undefined;
  if (!rec || typeof rec.eventType !== "string" || !rec.data || typeof rec.data !== "object") return undefined;
  return { seq: typeof rec.seq === "number" ? rec.seq : 0, eventType: rec.eventType, data: rec.data as Record<string, unknown> };
}

function entryTime(ts: unknown): number {
  const n = typeof ts === "string" ? Date.parse(ts) : Number(ts);
  return Number.isFinite(n) ? n : 0;
}

/**
 * The snapshot of run `runId` from the session entries, or `undefined` when its
 * `flow_started` record is absent. Scans backwards to the run start, then folds
 * only that run's records forward.
 */
export function buildRunSnapshot(entries: readonly SessionEntryLike[], runId: string): RunSnapshotData | undefined {
  let start = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const rec = flowRecord(entries[i]);
    if (rec?.eventType === "flow_started" && rec.data.runId === runId) {
      start = i;
      break;
    }
  }
  if (start < 0) return undefined;
  let state: FlowState | null = null;
  for (let i = start; i < entries.length; i++) {
    const rec = flowRecord(entries[i]);
    if (!rec || rec.data.runId !== runId) continue;
    const event = { seq: rec.seq, timestamp: entryTime(entries[i].timestamp), eventType: rec.eventType, data: rec.data };
    state = reduceFlowEvent(state, event as unknown as DashboardEvent);
  }
  if (!state) return undefined;
  return trimToBudget({
    runId,
    flowName: state.flowName,
    startedAt: entryTime(entries[start].timestamp),
    state: serializeFlowState(state),
  });
}

/** Per-bus activation counter: a reload re-activates on the SAME bus, leaving the old listeners attached. */
const GENERATION_KEY = Symbol.for("pi-dashboard.flows.runReporterGeneration");

export function startRunSnapshotReporter(pi: PiLike): void {
  const events = pi.events;
  if (!events || typeof events.emit !== "function" || typeof events.on !== "function") return;
  const generations = ((globalThis as Record<symbol, unknown>)[GENERATION_KEY] ??= new WeakMap()) as WeakMap<object, number>;
  const generation = (generations.get(events) ?? 0) + 1;
  generations.set(events, generation);
  const current = () => generations.get(events) === generation;
  let active: { runId: string; flowName?: string } | undefined;
  const signalChange = () => {
    try {
      events.emit(BACKGROUND_WORK_CHANGED, {});
    } catch {
      /* best-effort */
    }
  };
  let sessionManager: SessionManagerLike | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const build = () => {
    timer = undefined;
    try {
      const run = active;
      if (!run || !sessionManager || typeof sessionManager.getEntries !== "function") return;
      const snapshot = buildRunSnapshot(sessionManager.getEntries(), run.runId);
      if (snapshot && active?.runId === run.runId) events.emit(RUN_SNAPSHOT_CHANNEL, snapshot);
    } catch {
      /* best-effort: the orphan re-ask or a refresh asks again */
    }
  };
  const runIdOf = (data: unknown): string | undefined => {
    const id = (data as { runId?: unknown } | null | undefined)?.runId;
    return typeof id === "string" && id ? id : undefined;
  };

  try {
    pi.on?.("session_start", (_event, ctx) => {
      const sm = (ctx as { sessionManager?: SessionManagerLike } | null | undefined)?.sessionManager;
      if (sm) sessionManager = sm;
    });
    pi.on?.("session_shutdown", () => {
      const wasActive = active !== undefined;
      active = undefined;
      if (wasActive) signalChange();
      if (timer) clearTimeout(timer);
      timer = undefined;
    });
    events.on("flow:flow-started", (data) => {
      const runId = runIdOf(data);
      if (!runId) return;
      const name = (data as { flowName?: unknown } | null)?.flowName;
      active = { runId, flowName: typeof name === "string" && name ? name : undefined };
      signalChange();
    });
    events.on(BACKGROUND_WORK_PROBE, (payload) => {
      const entries = (payload as { entries?: unknown[] } | null | undefined)?.entries;
      // A superseded (pre-reload) instance must not double-report the same run.
      if (!current() || !active || !Array.isArray(entries)) return;
      entries.push({ kind: "flow", count: 1, ...(active.flowName ? { label: active.flowName } : {}) });
    });
    events.on("flow:complete", (data) => {
      const runId = runIdOf(data);
      if (runId && runId === active?.runId) {
        active = undefined;
        signalChange();
      }
    });
    events.on(FLOW_FILES_REQUEST_EVENT, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(build, DEBOUNCE_MS);
      (timer as { unref?: () => void }).unref?.();
    });
  } catch {
    /* never break activation */
  }
}
