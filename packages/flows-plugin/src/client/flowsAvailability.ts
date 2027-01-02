/**
 * Flow-event probe backing part of flows-plugin's `shouldRenderFlowsSubcard`
 * predicate.
 *
 * The former per-session availability cache (populated from `commandsList` via a
 * module-level subscriber) is retired: the gate now reads live per-session-data
 * + plugin config directly in `shouldRender.ts`, so a mirrored cache is no
 * longer needed. Only the flow-event memo survives here.
 *
 * See change: fix-empty-flows-subcard.
 */
import { getSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime";
import { FLOW_CATALOG_EVENT } from "../flow-catalog-contract.js";
import { isFlowEvent } from "../reducer.js";

// Per-session memo for "has this session seen any flow event?". Keyed on the
// session-events array reference (stable until the next publish) so the scan
// runs only when the event list grows; once true it stays true (flow events
// are append-only). Lets the FLOWS subcard reattach on cold load after replay,
// where the flow-catalog/`commandsList` availability signal is NOT replayed and
// is closed-by-default. See change: replay-persisted-flow-runs (task 5.5).
const flowEventMemo = new Map<string, { ref: readonly unknown[] | null; has: boolean }>();

/**
 * True when the session's replayed/live event stream contains any `flow_*`
 * event. Synchronous, cheap (ref-memoized + sticky-true), safe to call from
 * the `shouldRenderFlowsSubcard` predicate.
 */
export function sessionHasFlowEvents(sessionId: string): boolean {
  const cached = flowEventMemo.get(sessionId);
  if (cached?.has) return true;
  const events = getSessionEvents(sessionId);
  if (cached && cached.ref === events) return false;
  // The catalog is session metadata, not flow activity: it never opens the
  // FLOWS subcard. See change: flows-dock-chip-and-panel-actions.
  const has = events.some((e) => {
    const type = (e as { eventType: string }).eventType;
    return type !== FLOW_CATALOG_EVENT && isFlowEvent(type);
  });
  flowEventMemo.set(sessionId, has ? { ref: null, has: true } : { ref: events, has: false });
  return has;
}

/**
 * Test-only: inspect the memoized event array reference for a session.
 *
 * @internal
 */
export function __getFlowEventMemoRefForTests(sessionId: string): readonly unknown[] | null | undefined {
  return flowEventMemo.get(sessionId)?.ref;
}

/**
 * Test-only: clear the flow-event memo so cases start from a clean slate.
 *
 * @internal
 */
export function __resetFlowsAvailabilityForTests(): void {
  flowEventMemo.clear();
}
