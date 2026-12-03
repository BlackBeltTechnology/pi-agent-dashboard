/**
 * Plugin-internal per-session flow state.
 *
 * Replaces what `packages/client/src/lib/event-reducer.ts` does today
 * for `flowState` and `flowStates` — but lives inside flows-plugin so
 * the dashboard shell carries no flow knowledge.
 *
 * Wiring:
 *   - `useSessionEvents(sessionId)` (from dashboard-plugin-runtime) is
 *     the only read into shell state. It returns the raw event stream
 *     for the session.
 *   - `useMemo` runs `reduceFlowEvent` over the events, producing
 *     `{ flowState, flowStates }`.
 *   - The hook `useFlowsSessionState(sessionId)` returns the derived
 *     state. Components self-gate on null returns.
 *
 * Per-session caching is handled by React's natural per-component
 * memo: each consumer component calls `useFlowsSessionState(session.id)`
 * inside its own render and gets a `useMemo`-stable reference. There
 * is intentionally no shared `Map<sessionId, ...>` because such a cache
 * would either leak (unbounded growth as sessions come and go) or
 * require eviction, neither of which is necessary when the reducer is
 * cheap and React already memoizes per-render.
 *
 * See change: pluginize-flows-via-registry.
 */

import { useSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useMemo } from "react";
import { FLOW_CATALOG_EVENT, type FlowCatalogEntry, parseCatalogPayload } from "../flow-catalog-contract.js";
import { deserializeFlowState, FLOW_RUN_SNAPSHOT_EVENT } from "../flow-state-serialize.js";
import { isFlowEvent, reduceFlowEvent } from "../reducer.js";
import type { FlowState } from "../types.js";
import { toEventTime } from "./flow-idle-state.js";

/** Shape exposed to flows-plugin components for a single session. */
export interface FlowsSessionState {
  /** The currently-displayed flow's state, or null when no flow is active. */
  flowState: FlowState | null;
  /**
   * All flows seen for this session keyed by `flow.flowName` (each name's
   * latest-started run). Iterates in ascending rank (start time, then
   * first-seen order), so the last entry is the newest. Used by components
   * that render multiple flows (FlowDashboard's tab bar).
   * See change: fix-flow-reattach-per-run-state (D2).
   */
  flowStates: ReadonlyMap<string, FlowState>;
  /** Epoch ms of the newest `flow_started` (or run snapshot start) in the
   *  stream (attach baseline / consumption clock). See change:
   *  attach-flow-before-run (D4). */
  lastFlowStartedAt?: number;
  /** Latest start pi-flows refused (`flow_complete` status `rejected`) (D7). */
  lastRejection?: { flowName: string; reason?: string; timestamp: number };
  /** Newest `flow_catalog` in the stream (replayed included); `undefined` =
   *  unknown (never seen). See change: flows-dock-chip-and-panel-actions (D1, D5). */
  catalog?: readonly FlowCatalogEntry[];
  /** Runs with an event but no state, no `flow_complete` and no close: their
   *  start fell outside the loaded events. Present only when non-empty.
   *  See change: fix-flow-reattach-per-run-state (D5). */
  orphanRunIds?: readonly string[];
}

const EMPTY_STATE: FlowsSessionState = Object.freeze({
  flowState: null,
  flowStates: new Map() as ReadonlyMap<string, FlowState>,
});

/** A run (or the legacy slot) competing for the flow slot. */
interface Candidate {
  state: FlowState;
  startedAt: number;
  order: number;
  closed: boolean;
  runId?: string;
}

const ranksAbove = (a: Candidate, b: Candidate): boolean =>
  a.startedAt !== b.startedAt ? a.startedAt > b.startedAt : a.order > b.order;

function top(cands: Iterable<Candidate>): Candidate | undefined {
  let best: Candidate | undefined;
  for (const c of cands) if (!best || ranksAbove(c, best)) best = c;
  return best;
}

const runIdOf = (data: Record<string, unknown>): string | undefined =>
  typeof data.runId === "string" && data.runId ? data.runId : undefined;

/**
 * Reduce a session's event stream into flow state. Pure function — no React,
 * no side effects. Exported for tests.
 *
 *   - Per-run reduction: an event with `data.runId` folds into that run's own
 *     state, so runs interleaved by seq (pi-flows restarts seq per process)
 *     never corrupt each other. The last `flow_run_snapshot` per run seeds its
 *     state; a malformed one is ignored.
 *   - Slot = latest-started run (`flow_started` / snapshot time, then
 *     first-seen order); `null` when that run is closed (no fallback).
 *   - `flow_summary_dismissed` with a `runId` closes that run, independent of
 *     event order (closed beats running); without one it clears everything.
 *   - `flow_summary_*` (no runId) apply to the slot run of the same name; a
 *     rejected `flow_complete` only sets `lastRejection`; any other runId-less
 *     event folds into a legacy slot exactly as before.
 *
 * Iterating the full event stream on every render is fine: the event
 * stream's reference is stable (returned from `useSessionEvents`) and
 * the calling hook is wrapped in `useMemo` keyed on that reference,
 * so the reduction only re-runs when a new event arrives.
 *
 * See changes: persist-flow-run-close, fix-flow-reattach-per-run-state (D1, D2, D5).
 */
export function reduceFlowsSessionState(
  events: readonly DashboardEvent[],
): FlowsSessionState {
  const runs = new Map<string, FlowState>();
  const startedAt = new Map<string, number>();
  // First-seen index per runId (rank tie-break); keys = every runId seen.
  const order = new Map<string, number>();
  const terminal = new Set<string>();
  let nextOrder = 0;
  // Legacy slot (runId-less pi-flows): the previous single-slot fold, plus the
  // per-name states it left behind.
  let legacy: FlowState | null = null;
  let legacyRank = { startedAt: Number.NEGATIVE_INFINITY, order: -1 };
  const legacyStates = new Map<string, Candidate>();
  let lastFlowStartedAt: number | undefined;
  let lastRejection: FlowsSessionState["lastRejection"];
  let catalog: FlowCatalogEntry[] | undefined;
  // Runs dismissed by runId (live or replayed `flow-run-close`). Applied after
  // the loop: replay sorts close records by seq, so one may precede its run.
  // See change: persist-flow-run-close (D2).
  const closedRunIds = new Set<string>();

  // Per run, the newest snapshot that deserializes seeds its state (found
  // backwards, so a valid last snapshot is decoded once; a malformed one is
  // skipped, leaving the previous valid one as the seed).
  const seedAt = new Map<string, { index: number; state: FlowState }>();
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.eventType !== FLOW_RUN_SNAPSHOT_EVENT) continue;
    const id = runIdOf(e.data ?? {});
    if (!id || seedAt.has(id)) continue;
    const state = deserializeFlowState((e.data ?? {}).state);
    if (state) seedAt.set(id, { index: i, state });
  }

  const noteStart = (ts: number) => {
    if (lastFlowStartedAt === undefined || ts > lastFlowStartedAt) lastFlowStartedAt = ts;
  };
  const seen = (runId: string) => {
    if (!order.has(runId)) order.set(runId, nextOrder++);
  };
  /** Candidates for the slot: every run, plus the legacy slot. */
  const slotCandidates = (): Candidate[] => {
    const out: Candidate[] = [...runs].map(([runId, state]) => ({
      state,
      startedAt: startedAt.get(runId) ?? Number.NEGATIVE_INFINITY,
      order: order.get(runId) ?? -1,
      closed: closedRunIds.has(runId),
      runId,
    }));
    if (legacy) out.push({ state: legacy, ...legacyRank, closed: false });
    return out;
  };
  const setLegacy = (s: FlowState | null) => {
    legacy = s;
    if (s) legacyStates.set(s.flowName, { state: s, ...legacyRank, closed: false });
  };

  // Diagnostic counter for C1 — see fix-flows-plugin-polish. Gated to dev.
  let flowEventCount = 0;

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.eventType === FLOW_CATALOG_EVENT) {
      // Catalog is session metadata, not flow progress: latest wins, never
      // touches flowState / flowStates (no chat row, no panel).
      const parsed = parseCatalogPayload(event.data);
      if (parsed) catalog = parsed;
      continue;
    }
    if (!isFlowEvent(event.eventType)) continue;
    flowEventCount++;
    const data = event.data ?? {};
    const type = event.eventType;
    const runId = runIdOf(data);
    if (type === "flow_summary_dismissed") {
      if (runId) {
        closedRunIds.add(runId);
      } else {
        // Legacy clear-all: every run seen so far (orphans included) stays gone.
        for (const id of order.keys()) closedRunIds.add(id);
        runs.clear();
        legacy = null;
        legacyStates.clear();
      }
      continue;
    }
    if (type === "flow_complete" && data.status === "rejected") {
      // A refused start never refers to a held run. (attach-flow-before-run D10)
      lastRejection = {
        flowName: String(data.flowName ?? ""),
        reason: typeof data.reason === "string" ? data.reason : undefined,
        timestamp: toEventTime(event.timestamp),
      };
      continue;
    }
    if (type === FLOW_RUN_SNAPSHOT_EVENT) {
      if (!runId) continue;
      // First sight counts for the rank tie-break even when this snapshot is
      // not the one that seeds the state.
      seen(runId);
      const seed = seedAt.get(runId);
      if (seed?.index !== i) continue;
      runs.set(runId, seed.state);
      const ts = toEventTime(data.startedAt);
      startedAt.set(runId, ts);
      noteStart(ts);
      continue;
    }
    if (runId) {
      seen(runId);
      if (type === "flow_started") {
        const ts = toEventTime(event.timestamp);
        startedAt.set(runId, ts);
        noteStart(ts);
      } else if (type === "flow_complete") {
        terminal.add(runId);
      }
      const next = reduceFlowEvent(runs.get(runId) ?? null, event);
      if (next) runs.set(runId, next);
      continue;
    }
    if (type === "flow_summary_started" || type === "flow_summary_ready") {
      const slot = top(slotCandidates());
      if (!slot || (typeof data.flowName === "string" && data.flowName !== slot.state.flowName)) continue;
      const next = reduceFlowEvent(slot.state, event);
      if (!slot.runId) setLegacy(next);
      else if (next) runs.set(slot.runId, next);
      continue;
    }
    if (type === "flow_started") {
      const ts = toEventTime(event.timestamp);
      legacyRank = { startedAt: ts, order: nextOrder++ };
      noteStart(ts);
    }
    setLegacy(reduceFlowEvent(legacy, event));
  }

  const cands = slotCandidates();
  const slot = top(cands);
  const flowState = slot && !slot.closed ? slot.state : null;
  // Per name: its top run (legacy states included), dropped when that run is
  // closed; built in ascending rank order (D2 contract).
  const byName = new Map<string, Candidate>();
  for (const c of [...cands, ...legacyStates.values()]) {
    const cur = byName.get(c.state.flowName);
    if (!cur || ranksAbove(c, cur)) byName.set(c.state.flowName, c);
  }
  const flowStates = new Map<string, FlowState>(
    [...byName.values()]
      .filter((c) => !c.closed)
      .sort((a, b) => (ranksAbove(a, b) ? 1 : ranksAbove(b, a) ? -1 : 0))
      .map((c) => [c.state.flowName, c.state]),
  );
  const orphanRunIds = [...order.keys()].filter((id) => !runs.has(id) && !terminal.has(id) && !closedRunIds.has(id));

  if (typeof import.meta !== "undefined" && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    if (flowEventCount > 0) {
      // eslint-disable-next-line no-console
      console.debug(
        "[flows] reduceFlowsSessionState",
        {
          totalEvents: events.length,
          flowEvents: flowEventCount,
          resolvedFlowName: flowState?.flowName,
          resolvedFlowStatus: flowState?.status,
          flowsCount: flowStates.size,
        },
      );
    }
  }

  if (
    flowState === null &&
    flowStates.size === 0 &&
    lastFlowStartedAt === undefined &&
    lastRejection === undefined &&
    catalog === undefined &&
    orphanRunIds.length === 0
  ) {
    return EMPTY_STATE;
  }

  return {
    flowState,
    flowStates,
    lastFlowStartedAt,
    lastRejection,
    ...(catalog !== undefined ? { catalog } : {}),
    ...(orphanRunIds.length > 0 ? { orphanRunIds } : {}),
  };
}

/**
 * Hook — derive flow state for a session from its event
 * stream. Result is `useMemo`-stable across renders that don't bring
 * a new event for this session.
 *
 * Plugin components SHALL call this with their `session.id` (from the
 * standard slot prop contract) and self-gate on null returns:
 *
 * ```tsx
 * const { flowState } = useFlowsSessionState(session.id);
 * if (!flowState) return null;
 * ```
 *
 * Returns the frozen `EMPTY_STATE` constant when no flow activity has
 * happened for this session, so the same reference is shared across
 * many same-state renders.
 */
export function useFlowsSessionState(sessionId: string): FlowsSessionState {
  const events = useSessionEvents(sessionId);
  return useMemo(() => reduceFlowsSessionState(events), [events]);
}
