/**
 * `FlowState` ↔ JSON for the bridge's active-run snapshot (`flow_run_snapshot`),
 * plus the byte budget that keeps a snapshot under the store's per-event ceiling.
 *
 * - `serializeFlowState`: `agents` Map → entry array; every string capped at
 *   {@link SNAPSHOT_STRING_CAP} (the cap live events already get).
 * - `deserializeFlowState`: the inverse; `null` for a missing / malformed state
 *   (e.g. the store's `__truncated` placeholder) so the client ignores it.
 * - `trimToBudget`: shrinks an over-budget snapshot `data` envelope in order —
 *   oldest tool bodies, then oldest non-log entries, then all but code-step logs
 *   — and sets `historyTrimmed`. Cards, statuses, DAG steps, groups and questions
 *   are never trimmed.
 *
 * Pure; shared by the bridge (build) and the client (seed).
 * See change: fix-flow-reattach-per-run-state (D4).
 */
import type { FlowDetailEntry } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FlowAgentState, FlowState } from "./types.js";

/** Dashboard event type of a bridge run snapshot (bus channel `flow:run-snapshot`). */
export const FLOW_RUN_SNAPSHOT_EVENT = "flow_run_snapshot";

/** Per-string cap (same as the store's generic string cap). */
export const SNAPSHOT_STRING_CAP = 4000;
/** Snapshot `data` budget: min(192 KiB, default 256 KiB ceiling − 8 KiB). */
export const SNAPSHOT_BUDGET_BYTES = 192 * 1024;

/** JSON shape of a `FlowState` (agents as an entry array). */
export type SerializedFlowState = Omit<FlowState, "agents"> & { agents: Array<[string, FlowAgentState]> };

/** `flow_run_snapshot` event data. */
export interface RunSnapshotData {
  runId: string;
  flowName: string;
  /** Epoch ms of the run's `flow_started`. */
  startedAt: number;
  state: SerializedFlowState;
}

function capStrings<T>(value: T): T {
  if (typeof value === "string") return (value.length > SNAPSHOT_STRING_CAP ? value.slice(0, SNAPSHOT_STRING_CAP) : value) as T;
  if (Array.isArray(value)) return value.map(capStrings) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = capStrings(v);
    return out as T;
  }
  return value;
}

export function serializeFlowState(state: FlowState): SerializedFlowState {
  return capStrings({ ...state, agents: [...state.agents] }) as SerializedFlowState;
}

/** Inverse of {@link serializeFlowState}; `null` when `raw` is not a state. */
export function deserializeFlowState(raw: unknown): FlowState | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<SerializedFlowState>;
  if (typeof s.flowName !== "string" || typeof s.status !== "string" || !Array.isArray(s.agents)) return null;
  const agents = new Map<string, FlowAgentState>();
  for (const entry of s.agents) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || !entry[1] || typeof entry[1] !== "object") return null;
    const a = entry[1] as FlowAgentState;
    agents.set(entry[0], {
      ...a,
      blockedBy: Array.isArray(a.blockedBy) ? a.blockedBy : [],
      recentTools: Array.isArray(a.recentTools) ? a.recentTools : [],
      detailHistory: Array.isArray(a.detailHistory) ? a.detailHistory : [],
    });
  }
  return { ...(s as SerializedFlowState), agents };
}

const encoder = new TextEncoder();
const byteLen = (v: unknown): number => encoder.encode(JSON.stringify(v)).length;

const isCodeStep = (a: FlowAgentState): boolean => a.nodeKind === "code" || a.nodeKind === "code-decision";
/** A code / code-decision step's `flow_assistant_text` log line — never trimmed. */
const isLog = (a: FlowAgentState, e: FlowDetailEntry): boolean => isCodeStep(a) && e.kind === "text";

/** Every card (step cards, then fan-out item cards) holding a detail history. */
function cards(state: SerializedFlowState): FlowAgentState[] {
  const out = state.agents.map(([, a]) => a);
  for (const items of Object.values(state.groups ?? {})) for (const i of items) if (i) out.push(i);
  return out;
}

/**
 * Bound a snapshot `data` envelope to `budget` bytes (UTF-8 JSON). Returns `data`
 * unchanged when it fits; otherwise a trimmed copy with `state.historyTrimmed`.
 */
export function trimToBudget(data: RunSnapshotData, budget: number = SNAPSHOT_BUDGET_BYTES): RunSnapshotData {
  if (byteLen(data) <= budget) return data;
  const copy = JSON.parse(JSON.stringify(data)) as RunSnapshotData;
  copy.state.historyTrimmed = true;
  const all = cards(copy.state);
  let size = byteLen(copy);
  const fits = () => size <= budget;

  // 1. Empty the oldest tool bodies (keep toolName; keep a recorded output
  //    marker so a later live result never attaches to a trimmed call).
  for (const card of all) {
    for (let i = 0; i < card.detailHistory.length && !fits(); i++) {
      const e = card.detailHistory[i];
      if (e.kind !== "tool") continue;
      const before = byteLen(e);
      const trimmed: FlowDetailEntry = { ...e, input: "", ...(e.output !== undefined ? { output: "" } : {}) };
      card.detailHistory[i] = trimmed;
      size -= before - byteLen(trimmed);
    }
  }
  size = byteLen(copy);
  if (fits()) return copy;

  // 2. Drop the oldest non-log entries until it fits. Run to the end, this is
  //    step 3 of D4 (only code-step logs remain).
  //    The running size is an estimate (separator commas), so re-measure and
  //    repeat while entries remain to drop.
  while (!fits()) {
    let dropped = false;
    for (const card of all) {
      if (fits()) break;
      const kept: FlowDetailEntry[] = [];
      for (const e of card.detailHistory) {
        if (!fits() && !isLog(card, e)) {
          size -= byteLen(e) + 1;
          dropped = true;
        } else kept.push(e);
      }
      card.detailHistory = kept;
    }
    if (!dropped) break;
    size = byteLen(copy);
  }
  return copy;
}
