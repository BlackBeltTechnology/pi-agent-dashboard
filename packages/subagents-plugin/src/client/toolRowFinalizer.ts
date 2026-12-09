/**
 * `Agent` tool-row finalizer of the subagents plugin.
 *
 * The shell's pure event reducer asks this finalizer FIRST at every site where a
 * subagent's outcome and an `Agent` chat row meet; it is the only writer of
 * the plugin's `SessionState.pluginState` slot besides the slice (`./sessionEventReducer.ts`). The
 * shell registers it on the plugin's behalf (the client entry exports it as
 * `toolRowFinalizers`). A hook returns the new state, or `undefined` to decline
 * (the shell's generic heal then runs: with the plugin disabled an orphan Agent
 * row still stops spinning, it just carries no subagent state).
 *
 * Hooks (all pure; they never mutate their input):
 * - `onSessionEvent`: `subagent_completed|failed` write `completed`/`failed` and stop
 *   the subagent's running Agent row; `agent_settled` stops rows whose subagent is
 *   already terminal.
 * - `onToolExecution`: `tool_execution_update` hydrates `running` from the durable
 *   `partialResult` (late-tick block included); `tool_execution_end` backfills the
 *   terminal state so `/resume` + refresh re-hydrate the inspector map.
 *
 * Contract (spec `session-end-orphan-heal`): finalize only `running` rows; never
 * clobber a real terminal row; a synthesized (`healedBy`) event never changes a
 * `completed`/`failed` subagent; heal provenance is recorded on the subagent and a
 * real write clears it. The dual index (`agentId` + `agentSessionId`) is kept by
 * `setSubagentState`, so both keys share ONE object.
 *
 * See change: decouple-plugins-from-core (D5 item 8); finalize-agent-card-on-subagent-stop;
 * fix-replay-fabricates-orphan-end-for-live-calls; fix-subagent-live-detail-durable-hydration.
 */
import type { ToolRowFinalizer, ToolRowFinalizerOpts } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  isTerminalSubagentStatus,
  readSubagentDetails,
  type SubagentState,
  setSubagentState,
} from "../subagent-types.js";
import type { DashboardEvent as SessionEventLike } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import {
  isBackgroundSubagent,
  type PluginSubagentState,
  REVIVABLE_HEALS,
  type SubagentSessionSlice,
} from "./sessionEventReducer.js";
import { subagentsOf, withSubagentMap } from "./pluginState.js";

/** Never-empty body when a completed subagent reported no result. */
export const SUBAGENT_DONE_NO_RESULT = "subagent finished";
/** Never-empty body when a failed subagent reported no error text. */
const SUBAGENT_FAILED_NO_ERROR = "subagent failed";

/**
 * Heal marker of a subagent its session reported it does not run.
 * See change: fix-background-subagent-ghost-rows (D5).
 */
const UNTRACKED_HEAL = "untracked";
/** Heal marker of a terminal status taken from the session's answer or registry. */
const SESSION_RECONCILE_HEAL = "session_reconcile";
/**
 * Heal marker of a background run the producer lists as `idle` (run ended, session alive).
 * Revivable like `untracked`. See change: move-subagents-to-plugin (D7).
 */
const IDLE_HEAL = "idle";
/** Error text of an untracked end (the full-screen view shows a localized line instead). */
const UNTRACKED_ERROR = "no longer tracked by its session";

/** Detail keys that exist only because a heal set them; a real end clears them. */
const HEAL_ONLY_DETAIL_KEYS = ["healedBy", "resultMissing"] as const;

/** The part of a chat row this finalizer reads and writes. */
interface AgentRow {
  role?: string;
  toolName?: string;
  toolStatus?: string;
  toolCallId?: string;
  toolDetails?: Record<string, unknown>;
  result?: string;
  startedAt?: number;
  duration?: number;
}

/** The part of the shell's session state this finalizer reads and writes. */
export interface AgentFinalizerState extends SubagentSessionSlice {
  messages: AgentRow[];
  toolCalls: Map<string, { status?: string }>;
}

type Data = Record<string, unknown>;
type Opts = ToolRowFinalizerOpts<AgentFinalizerState> | undefined;

/** `stopped` is terminal wherever `completed|failed` is. See change: subagent-queue-visibility (D4). */
const isTerminal = (sub: SubagentState | undefined): sub is SubagentState => isTerminalSubagentStatus(sub?.status);

/** A producer stop rides `subagents:completed` / a non-error end with `details.status: "stopped"`. */
const isStoppedDetails = (details: Data | undefined): boolean => details?.status === "stopped";

const stringOf = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/**
 * Newest-first indices of `Agent` rows a finalize may stop (design D2): top-level
 * `toolResult`, `toolName:"Agent"`, row running, `toolCalls` entry running. `agentId`
 * narrows to the row linked to that subagent.
 */
function eligibleAgentRows(state: AgentFinalizerState, agentId?: string): number[] {
  const out: number[] = [];
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m.role !== "toolResult" || m.toolName !== "Agent" || m.toolStatus !== "running" || !m.toolCallId) continue;
    if (state.toolCalls.get(m.toolCallId)?.status !== "running") continue;
    if (agentId !== undefined && m.toolDetails?.agentId !== agentId) continue;
    out.push(i);
    if (agentId !== undefined) break;
  }
  return out;
}

/**
 * Stop one running Agent row from its subagent's terminal state by reducing a
 * synthesized `tool_execution_end` through the shell's real end arm (design D1). The
 * timestamp is the TRIGGER's, so the same stream yields the same `duration`. A later
 * real end overwrites it. Without a `reduce` the row is left to the shell's neutral heal.
 */
function finalizeRowFromSubagent(
  state: AgentFinalizerState,
  toolCallId: string,
  sub: SubagentState,
  healedBy: string,
  timestamp: number,
  opts: Opts,
): AgentFinalizerState | undefined {
  if (!opts?.reduce) return undefined;
  const failedSub = sub.status === "failed";
  const stoppedSub = sub.status === "stopped";
  const result = failedSub ? sub.error || SUBAGENT_FAILED_NO_ERROR : sub.result || SUBAGENT_DONE_NO_RESULT;
  // A stopped subagent finalizes NON-error, carrying `status` + `stopReason`, so a row
  // healed before the real end renders stopped, not a success check (D4).
  const details: Record<string, unknown> = {
    agentId: sub.id,
    status: failedSub ? "error" : stoppedSub ? "stopped" : "completed",
    ...(stoppedSub && sub.stopReason ? { stopReason: sub.stopReason } : {}),
    ...(failedSub ? { error: result } : {}),
    ...(sub.durationMs !== undefined ? { durationMs: sub.durationMs } : {}),
    ...(sub.toolUses !== undefined ? { toolUses: sub.toolUses } : {}),
  };
  const next = opts.reduce(state, {
    eventType: "tool_execution_end",
    timestamp,
    data: { toolCallId, toolName: "Agent", result, isError: failedSub, healedBy, details },
  });
  return stoppedSub ? restampStopped(next, toolCallId, sub.stopReason) : next;
}

/**
 * The shell's end arm forces a healed non-error end to `status: "completed"`; a
 * stopped subagent's row must read `stopped` (design D4). Patch only that row.
 */
function restampStopped(
  state: AgentFinalizerState,
  toolCallId: string,
  stopReason: SubagentState["stopReason"],
): AgentFinalizerState {
  const idx = state.messages.findLastIndex((m) => m.toolCallId === toolCallId);
  if (idx === -1) return state;
  const messages = [...state.messages];
  messages[idx] = {
    ...messages[idx],
    toolDetails: { ...(messages[idx].toolDetails ?? {}), status: "stopped", ...(stopReason ? { stopReason } : {}) },
  };
  return { ...state, messages };
}

const laterOf = (a: number | undefined, b: unknown): number | undefined =>
  typeof b === "number" && Number.isFinite(b) && (a === undefined || b > a) ? b : a;

/** True when `existing` runs a later run than the one an end frame with `details` belongs to. */
function isEndOfEarlierRun(existing: SubagentState | undefined, details: Record<string, unknown> | undefined): boolean {
  if (existing?.status !== "running" && existing?.status !== "created") return false;
  const current = existing.slotGrantedAt;
  const ended = details?.slotGrantedAt;
  return typeof current === "number" && typeof ended === "number" && ended < current;
}

/** `subagent_completed|failed`: write the terminal state, then stop the subagent's Agent row. */
function onSubagentTerminal(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState {
  const data = event.data as Data;
  const id = data.id as string;
  if (typeof id !== "string" || !id) return state;
  const details = (data.details as Record<string, unknown> | undefined) ?? undefined;
  const existing = subagentsOf(state).get(id);
  // A synthesized heal never regresses a subagent that already reported a real terminal state.
  // See change: heal-orphaned-tool-cards-on-session-end (design D4).
  if (data.healedBy !== undefined && isTerminal(existing)) return state;
  // A real end of an earlier run (deferred under a saturated socket, or reordered) never
  // ends the run that started after it. See change: subagent-multi-run-liveness.
  if (data.healedBy === undefined && isEndOfEarlierRun(existing, details)) return state;
  const healedBy = stringOf(data.healedBy) || undefined;
  const subagents = new Map(subagentsOf(state));
  setSubagentState(subagents, {
    ...(existing ?? { id, type: (data.type as string) ?? "unknown", description: (data.description as string) ?? "" }),
    status: event.eventType === "subagent_failed" ? "failed" : isStoppedDetails(details) ? "stopped" : "completed",
    // Heal provenance (D5): set by a synthesized terminal, cleared by a real one.
    healedBy,
    result: data.result as string | undefined,
    error: data.error as string | undefined,
    durationMs: data.durationMs as number | undefined,
    tokens: data.tokens as SubagentState["tokens"],
    toolUses: data.toolUses as number | undefined,
    ...readSubagentDetails(details),
    liveBlock: undefined,
    // A terminal outcome never keeps a question pinned. See change: background-subagent-ux (D2).
    asking: undefined,
    // A `__truncated` placeholder still ends the row; the view says the result was too large.
    resultTruncated: data.__truncated === true ? true : undefined,
    // The end's time: a snapshot taken before it never revives the row (multi-run liveness).
    lastFrameAt: laterOf((existing as PluginSubagentState | undefined)?.lastFrameAt, event.timestamp),
  } as PluginSubagentState);
  const next: AgentFinalizerState = withSubagentMap(state, subagents);
  // The subagent stopped: finalize its Agent card even if the tool's own end was lost.
  // Propagates the trigger's heal marker (e.g. `session_ended`).
  // See change: finalize-agent-card-on-subagent-stop (D3a).
  if (typeof id === "string") {
    const [idx] = eligibleAgentRows(next, id);
    const sub = subagentsOf(next).get(id);
    if (idx !== undefined && sub) {
      return (
        finalizeRowFromSubagent(next, next.messages[idx].toolCallId!, sub, healedBy ?? "subagent_stopped", event.timestamp, opts) ??
        next
      );
    }
  }
  return next;
}

/** Body of the neutral settle heal: the turn ended, the subagent's outcome never arrived. */
export const SUBAGENT_STOPPED_SENTINEL_BODY = "subagent stopped — result not received";

/**
 * Neutral settle heal (design D4): the turn ended but neither the end nor the subagent's
 * outcome reached this client. The row stops spinning with the sentinel body and
 * `resultMissing`; the `toolCalls` entry stays `running` so the stale reconcile can still
 * fetch the authoritative result. No subagent backfill: an unknown subagent is not recorded
 * as completed. Moved from the shell reducer by move-subagents-to-plugin (D8).
 */
function neutralSettleAgentRow(state: AgentFinalizerState, idx: number, timestamp: number): AgentFinalizerState {
  const m = state.messages[idx];
  const messages = [...state.messages];
  messages[idx] = {
    ...m,
    toolStatus: "complete",
    result: SUBAGENT_STOPPED_SENTINEL_BODY,
    duration: typeof m.startedAt === "number" ? timestamp - m.startedAt : undefined,
    toolDetails: { ...(m.toolDetails ?? {}), status: "completed", healedBy: "turn_settled", resultMissing: true },
  } as AgentRow;
  return { ...state, messages };
}

/**
 * `agent_settled`: a foreground Agent call cannot outlive its parent's settle. A row
 * whose subagent is already terminal finishes with that outcome; every other running row
 * gets the neutral heal. See change: finalize-agent-card-on-subagent-stop (D4).
 */
function onTurnSettled(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState | undefined {
  let healed = onSettled(state, event, opts) ?? state;
  for (const idx of eligibleAgentRows(healed)) healed = neutralSettleAgentRow(healed, idx, event.timestamp);
  return healed === state ? undefined : healed;
}

/** Rows whose subagent is already terminal finish with its outcome (settle step 1). */
function onSettled(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState | undefined {
  let healed = state;
  for (const idx of eligibleAgentRows(state)) {
    const m = healed.messages[idx];
    const agentId = stringOf(m.toolDetails?.agentId);
    const sub = agentId ? subagentsOf(healed).get(agentId) : undefined;
    if (!isTerminal(sub)) continue;
    healed = finalizeRowFromSubagent(healed, m.toolCallId!, sub, "turn_settled", event.timestamp, opts) ?? healed;
  }
  return healed === state ? undefined : healed;
}

/**
 * Merge `patch` over the existing subagent, keeping prior non-undefined fields (live +
 * replay commute) and falling back to the details' own type/description for a first sight.
 */
function mergeSubagent(
  id: string,
  existing: SubagentState | undefined,
  details: Data | undefined,
  patch: Partial<SubagentState>,
): SubagentState {
  return {
    id,
    type: existing?.type ?? stringOf(details?.subagentType) ?? "unknown",
    description: existing?.description ?? stringOf(details?.description) ?? "",
    ...existing,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
  } as SubagentState;
}

/**
 * Revive a subagent a `session_ended` or `untracked` heal failed: running again, heal
 * marker and error dropped. See change: fix-background-subagent-ghost-rows (D5 Revive).
 */
function reopenHealedSubagent(subagents: Map<string, SubagentState>, agentId: string): Map<string, SubagentState> {
  const sub = subagents.get(agentId);
  if (!sub || !REVIVABLE_HEALS.has(sub.healedBy)) return subagents;
  const { healedBy: _h, error: _e, ...rest } = sub;
  const out = new Map(subagents);
  setSubagentState(out, { ...rest, status: "running" });
  return out;
}

/**
 * Hydrate one subagent `running` from the tick's `details`. A terminal subagent keeps its
 * status (a late/reordered partial never regresses it); the heal marker records why the
 * CURRENT terminal status exists, so a running write drops it.
 * See change: fix-replay-fabricates-orphan-end-for-live-calls (D5).
 */
function hydrateFromTick(
  subagents: Map<string, SubagentState>,
  agentId: string,
  details: Data,
  timestamp?: number,
): Map<string, SubagentState> {
  const out = new Map(subagents);
  const existing = out.get(agentId);
  const terminal = isTerminal(existing);
  const tokensUsage = details.tokensUsage as SubagentState["tokens"] | undefined;
  const merged = mergeSubagent(agentId, existing, details, {
    ...(terminal ? {} : { status: "running" }),
    ...(tokensUsage !== undefined ? { tokens: tokensUsage } : {}),
    ...readSubagentDetails(details),
  });
  if (!terminal) delete merged.healedBy;
  // A durable progress tick proves the subagent alive at forward time (D5 freshness).
  if (typeof timestamp === "number") (merged as PluginSubagentState).lastFrameAt = timestamp;
  setSubagentState(out, merged);
  return out;
}

/**
 * A finished subagent's card is not reopened by a late tick: restore the prior terminal
 * fields (incl. `toolStatus`, which the shell's elided revive flips to `running`) and the
 * prior `toolCalls` entry state (the revive seeds one), merge the rest.
 * See change: fix-backfill-elides-live-tools (D3).
 */
function keepTerminalRow(
  state: AgentFinalizerState,
  idx: number,
  priorRow: AgentRow,
  prior: AgentFinalizerState | undefined,
): AgentFinalizerState {
  const kept: Record<string, unknown> = { ...(state.messages[idx].toolDetails ?? {}) };
  for (const key of ["status", "error", ...HEAL_ONLY_DETAIL_KEYS]) {
    if (priorRow.toolDetails && key in priorRow.toolDetails) kept[key] = priorRow.toolDetails[key];
    else delete kept[key];
  }
  const messages = [...state.messages];
  messages[idx] = { ...state.messages[idx], toolStatus: priorRow.toolStatus, result: priorRow.result, toolDetails: kept };
  const toolCallId = priorRow.toolCallId;
  let toolCalls = state.toolCalls;
  if (prior && toolCallId && prior.toolCalls.get(toolCallId) !== state.toolCalls.get(toolCallId)) {
    toolCalls = new Map(state.toolCalls);
    const priorEntry = prior.toolCalls.get(toolCallId);
    if (priorEntry) toolCalls.set(toolCallId, priorEntry);
    else toolCalls.delete(toolCallId);
  }
  return { ...state, messages, toolCalls };
}

/**
 * The late-tick block, after hydration. A finished subagent's card stays terminal (a late tick
 * only merges stats); a row that just learned an agent id whose subagent already stopped is
 * finalized. See change: finalize-agent-card-on-subagent-stop (D3b, D5).
 */
function settleLateTick(
  next: AgentFinalizerState,
  idx: number,
  priorRow: AgentRow,
  priorRunning: boolean,
  tickAgentId: string | undefined,
  event: SessionEventLike,
  opts: Opts,
): AgentFinalizerState {
  if (!priorRunning) {
    const priorAgentId = stringOf(priorRow.toolDetails?.agentId) ?? tickAgentId;
    return isTerminal(priorAgentId ? subagentsOf(next).get(priorAgentId) : undefined)
      ? keepTerminalRow(next, idx, priorRow, opts?.prior)
      : next;
  }
  const toolCallId = (event.data as Data).toolCallId as string;
  const sub = tickAgentId ? subagentsOf(next).get(tickAgentId) : undefined;
  if (!isTerminal(sub) || next.messages[idx].role !== "toolResult" || next.toolCalls.get(toolCallId)?.status !== "running") {
    return next;
  }
  return finalizeRowFromSubagent(next, toolCallId, sub, "subagent_stopped", event.timestamp, opts) ?? next;
}

/**
 * `tool_execution_update`: durable live hydration of the inspector map from the Agent
 * tool's partial `details` (they carry the full running snapshot on every tick and ride
 * the DURABLE message channel that survives the loss of ephemeral `subagent_*` frames),
 * plus the late-tick block. `state` is post the shell's row write; `opts.prior` is the
 * pre-event state.
 * See change: fix-subagent-live-detail-durable-hydration, finalize-agent-card-on-subagent-stop (D3b, D5).
 */
function onUpdate(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState | undefined {
  const data = event.data as Data;
  const toolCallId = data.toolCallId as string;
  const partial = data.partialResult;
  const idx = state.messages.findLastIndex((m) => m.toolCallId === toolCallId);
  if (idx === -1 || state.messages[idx].toolName !== "Agent") return undefined;
  if (!partial || typeof partial !== "object") {
    // A detail-less (missing or plain-string partial) tick the shell used to revive an
    // elided row: undo it when the row's subagent is already terminal.
    // See change: fix-backfill-elides-live-tools (D3).
    const priorRow = opts?.prior?.messages[idx];
    const agentId = stringOf(priorRow?.toolDetails?.agentId);
    if (!priorRow || priorRow.toolStatus === "running" || !isTerminal(agentId ? subagentsOf(state).get(agentId) : undefined)) {
      return undefined;
    }
    return keepTerminalRow(state, idx, priorRow, opts?.prior);
  }
  const details = (partial as Data).details as Data | undefined;
  const tickAgentId = stringOf(details?.agentId);
  const priorRow = (opts?.prior ?? state).messages[idx] ?? state.messages[idx];
  // The shell reopened a row a `session_ended` heal had finalized (a live tick proves the
  // producer is alive); a row that was already running is not "reopened".
  const reopened = priorRow.toolStatus !== "running" && priorRow.toolDetails?.healedBy === "session_ended";
  const priorRunning = priorRow.toolStatus === "running" || reopened;

  // Reopen a subagent the SAME heal failed — only when its terminal state came from that heal.
  const rowAgentId = tickAgentId ?? stringOf(priorRow.toolDetails?.agentId);
  let subagents = reopened && rowAgentId ? reopenHealedSubagent(subagentsOf(state), rowAgentId) : subagentsOf(state);
  if (tickAgentId && details) subagents = hydrateFromTick(subagents, tickAgentId, details, event.timestamp);
  let next: AgentFinalizerState = subagents === subagentsOf(state) ? state : withSubagentMap(state, subagents);

  next = settleLateTick(next, idx, priorRow, priorRunning, tickAgentId, event, opts);
  return next === state ? undefined : next;
}

// ── Liveness reconcile (change: fix-background-subagent-ghost-rows, D5) ──────────────


type ReconcileVerdict = { kind: "untracked" } | { kind: "idle" } | { kind: "status"; status: "completed" | "failed" | "stopped" };

const finiteNumber = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * A reconcile frame may change `sub` only when it is live (`created`/`running`) and no live
 * frame newer than the frame's time `at` was seen for it (absent `lastFrameAt` = none in
 * the loaded history). Every compared time is a pi-host `Date.now()`.
 */
function reconcilable(sub: SubagentState | undefined, at: number | undefined): sub is SubagentState {
  if (!sub || (sub.status !== "created" && sub.status !== "running")) return false;
  const last = (sub as PluginSubagentState).lastFrameAt;
  if (last === undefined) return true;
  // A frame without a time cannot prove the subagent's frames older: keep it live.
  return at !== undefined && last <= at;
}

/**
 * Reverse ghost: a background row shown terminal while the producer lists it running (its
 * next run's `subagent_started` was lost). Only when no frame newer than the snapshot was
 * seen. See change: subagent-multi-run-liveness.
 */
function revivable(sub: SubagentState, at: number | undefined): boolean {
  if (!isTerminal(sub) || !isBackgroundSubagent(sub) || at === undefined) return false;
  const last = (sub as PluginSubagentState).lastFrameAt;
  return last === undefined || last <= at;
}

function reviveFromSnapshot(state: AgentFinalizerState, id: string, takenAt: number): AgentFinalizerState {
  const sub = subagentsOf(state).get(id);
  if (!sub) return state;
  const subagents = new Map(subagentsOf(state));
  setSubagentState(subagents, {
    ...sub,
    status: "running",
    // The snapshot is the newest frame: an older idle snapshot can no longer end the row.
    lastFrameAt: takenAt,
    // The lost run's real start is unknown; the snapshot time is its lower bound
    // (`slotGrantedAt` stays, it orders later frames).
    runStartedAt: takenAt,
    healedBy: undefined,
    result: undefined,
    error: undefined,
    durationMs: undefined,
    resultTruncated: undefined,
  } as PluginSubagentState);
  return withSubagentMap(state, subagents);
}

/** End one subagent through the existing terminal path (also finalizes its Agent row). */
function applyReconcile(
  state: AgentFinalizerState,
  id: string,
  verdict: ReconcileVerdict,
  timestamp: number,
  opts: Opts,
): AgentFinalizerState {
  const synthetic: SessionEventLike =
    verdict.kind === "untracked"
      ? { eventType: "subagent_failed", timestamp, data: { id, error: UNTRACKED_ERROR, healedBy: UNTRACKED_HEAL } }
      : verdict.kind === "idle"
        ? { eventType: "subagent_completed", timestamp, data: { id, details: { status: "completed" }, healedBy: IDLE_HEAL } }
        : {
          eventType: verdict.status === "failed" ? "subagent_failed" : "subagent_completed",
          timestamp,
          data: { id, details: { status: verdict.status }, healedBy: SESSION_RECONCILE_HEAL },
        };
  return onSubagentTerminal(state, synthetic, opts);
}

/** Verdict of a terminal answer: its status when known, else untracked. */
function terminalVerdict(status: unknown): ReconcileVerdict {
  return status === "completed" || status === "failed" || status === "stopped"
    ? { kind: "status", status }
    : { kind: "untracked" };
}

/**
 * `subagent_stop_result`: the session's combined answer to a per-subagent stop. `unknown`
 * (or `terminal` without a status) → untracked; `terminal` with a status → that status;
 * `queued` / `running` → nothing (the real terminal frame follows). Claimed even when it
 * changes nothing, so the event never falls into the slice or a group row.
 */
function onStopResult(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState {
  const data = event.data as Data;
  const agentId = stringOf(data.agentId);
  if (!agentId) return state;
  let verdict: ReconcileVerdict | undefined;
  if (data.phase === "unknown") verdict = { kind: "untracked" };
  else if (data.phase === "terminal") verdict = terminalVerdict(data.status);
  if (!verdict) return state;
  const sub = subagentsOf(state).get(agentId);
  if (!reconcilable(sub, finiteNumber(data.answeredAt))) return state;
  return applyReconcile(state, sub.id, verdict, event.timestamp, opts);
}

/**
 * `subagent_registry_snapshot`: every subagent the session tracks. A live subagent of this
 * session absent from it ends untracked (background rows only); one listed `idle` ends with
 * the revivable `idle` marker; one listed with a terminal status takes it. The
 * map is per session, so another session's subagents are never touched.
 */
function onRegistrySnapshot(state: AgentFinalizerState, event: SessionEventLike, opts: Opts): AgentFinalizerState {
  const data = event.data as Data;
  if (!Array.isArray(data.entries)) return state;
  const takenAt = finiteNumber(data.takenAt);
  // A quiet snapshot (periodic reconcile) applies only the statuses it lists: an empty or
  // partial answer during a producer reload never ends a row. See change: background-subagent-ux (D3).
  const quiet = data.kind === "quiet";
  const listed = new Map<string, Data>();
  for (const e of data.entries) {
    const agentId = e && typeof e === "object" ? stringOf((e as Data).agentId) : undefined;
    if (agentId) listed.set(agentId, e as Data);
  }
  // De-dupe the dual index (agentId + agentSessionId point at one object).
  const targets = new Map<string, SubagentState>();
  for (const sub of subagentsOf(state).values()) if (!targets.has(sub.id)) targets.set(sub.id, sub);
  let next = state;
  for (const sub of targets.values()) {
    const entry = listed.get(sub.id) ?? (sub.agentSessionId !== undefined ? listed.get(sub.agentSessionId) : undefined);
    if (entry) next = applySnapshotIdentity(next, sub.id, entry, reconcilable(sub, takenAt));
    if (entry?.status === "running" && revivable(sub, takenAt)) {
      next = reviveFromSnapshot(next, sub.id, takenAt as number);
      // Fresh by `revivable`: the snapshot's question applies with live authority.
      next = applySnapshotIdentity(next, sub.id, entry, true);
      continue;
    }
    if (!reconcilable(sub, takenAt)) continue;
    const inSnapshot = entry !== undefined;
    const status = entry?.status;
    let verdict: ReconcileVerdict | undefined;
    // The producer's registry lists background runs only: a foreground row is never "missing".
    if (!inSnapshot) verdict = !quiet && isBackgroundSubagent(sub) ? { kind: "untracked" } : undefined;
    else if (status === "idle") verdict = { kind: "idle" };
    else if (status === "completed" || status === "failed" || status === "stopped") verdict = { kind: "status", status };
    if (verdict) next = applyReconcile(next, sub.id, verdict, event.timestamp, opts);
  }
  return next;
}

/**
 * Store a snapshot entry's `bg-…` id, and (only for a live row no newer frame contradicts)
 * its asking state: the parsed question when listed asking, cleared when listed without.
 * See change: background-subagent-ux (D3).
 */
function applySnapshotIdentity(state: AgentFinalizerState, id: string, entry: Data, live: boolean): AgentFinalizerState {
  const sub = subagentsOf(state).get(id) as PluginSubagentState | undefined;
  if (!sub) return state;
  const backgroundId = stringOf(entry.id) ?? sub.backgroundId;
  let asking = sub.asking;
  if (live) {
    const a = entry.asking && typeof entry.asking === "object" ? (entry.asking as Data) : undefined;
    const questionId = stringOf(a?.questionId);
    const question = stringOf(a?.question);
    asking = a ? { ...(questionId ? { questionId } : {}), ...(question ? { question } : {}) } : undefined;
  }
  if (backgroundId === sub.backgroundId && JSON.stringify(asking) === JSON.stringify(sub.asking)) return state;
  const subagents = new Map(subagentsOf(state));
  setSubagentState(subagents, { ...sub, backgroundId, asking } as PluginSubagentState);
  return withSubagentMap(state, subagents);
}

/** Build the terminal patch of a `tool_execution_end` for its subagent. */
function endPatch(data: Data, endDetails: Data | undefined): Partial<SubagentState> {
  const isError = data.isError as boolean;
  const resultStr = stringOf(data.result);
  const durationMs = typeof endDetails?.durationMs === "number" ? endDetails.durationMs : undefined;
  const tokensUsage = endDetails?.tokensUsage as SubagentState["tokens"] | undefined;
  const toolUses = typeof endDetails?.toolUses === "number" ? endDetails.toolUses : undefined;
  return {
    status: isError ? "failed" : isStoppedDetails(endDetails) ? "stopped" : "completed",
    ...(resultStr && !isError ? { result: resultStr } : {}),
    ...(isError ? { error: resultStr ?? stringOf(endDetails?.error) } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(tokensUsage !== undefined ? { tokens: tokensUsage } : {}),
    ...(toolUses !== undefined ? { toolUses } : {}),
    ...readSubagentDetails(endDetails),
  };
}

/**
 * `tool_execution_end`: backfill the subagent map from the Agent's end so `/resume` and
 * page-refresh re-hydrate the inspector map (state replay re-emits only the end). The merge
 * keeps prior non-undefined fields, so a live `subagent_completed` before or after commutes.
 * A synthesized heal never regresses a subagent that is already terminal. See change:
 * add-subagent-inspector §12 (D7); heal-orphaned-tool-cards-on-session-end (D4).
 */
function onEnd(state: AgentFinalizerState, event: SessionEventLike): AgentFinalizerState | undefined {
  const data = event.data as Data;
  if (data.toolName !== "Agent") return undefined;
  const endDetails = data.details as Data | undefined;
  const agentId = stringOf(endDetails?.agentId);
  if (!agentId) return undefined;
  const existing = subagentsOf(state).get(agentId);
  if (data.healedBy !== undefined && isTerminal(existing)) return undefined;
  const merged = mergeSubagent(agentId, existing, endDetails, endPatch(data, endDetails));
  // Record which heal produced this terminal; a real end clears it.
  // See change: fix-replay-fabricates-orphan-end-for-live-calls (D5).
  const healedBy = stringOf(data.healedBy);
  if (healedBy) merged.healedBy = healedBy;
  else delete merged.healedBy;
  delete (merged as PluginSubagentState).asking;
  const subagents = new Map(subagentsOf(state));
  setSubagentState(subagents, merged);
  return withSubagentMap(state, subagents);
}

const agentFinalizer: ToolRowFinalizer<AgentFinalizerState> = {
  toolName: "Agent",
  onToolExecution(state, event, opts) {
    if (event.eventType === "tool_execution_update") return onUpdate(state, event, opts);
    if (event.eventType === "tool_execution_end") return onEnd(state, event);
    return undefined;
  },
  onTurnSettled(state, event, opts) {
    return onTurnSettled(state, event, opts);
  },
  onSessionEvent(state, event, opts) {
    if (event.eventType === "subagent_completed" || event.eventType === "subagent_failed") {
      return onSubagentTerminal(state, event, opts);
    }
    if (event.eventType === "subagent_stop_result") return onStopResult(state, event, opts);
    if (event.eventType === "subagent_registry_snapshot") return onRegistrySnapshot(state, event, opts);
    return undefined;
  },
};

/** Tool-row finalizers the shell registers on this plugin's behalf. */
export const toolRowFinalizers: ToolRowFinalizer<AgentFinalizerState>[] = [agentFinalizer];
