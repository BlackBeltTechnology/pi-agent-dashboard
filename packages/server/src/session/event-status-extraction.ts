/**
 * Extract session status/tool updates from forwarded events.
 * Returns partial DashboardSession updates, or null if the event is not relevant.
 */
import type { DashboardEvent, DashboardSession, SessionStatus } from "@blackbelt-technology/pi-dashboard-shared/types.js";

// Use null (not undefined) for fields that must be cleared — undefined is
// dropped during JSON serialisation so the browser would keep the stale value.
type SessionUpdates = Partial<Pick<DashboardSession, "status" | "model" | "thinkingLevel" | "compacting" | "contextTokens">> & {
  currentTool?: string | null;
};

/**
 * Accumulate token/cost stats from a batch of events (e.g. loaded from disk).
 * Returns partial session updates with totals, or null if no stats found.
 */
export function extractStatsFromEvents(
  events: Array<{ eventType: string; data: Record<string, unknown> }>,
): Partial<DashboardSession> | null {
  let tokensIn = 0;
  let tokensOut = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  let contextTokens: number | null | undefined;
  let contextWindow: number | undefined;
  let found = false;

  for (const evt of events) {
    // The size before a compaction says nothing about the size after it: unknown until the next turn.
    if (evt.eventType === "session_compact") contextTokens = null;
    if (evt.eventType !== "stats_update") continue;
    found = true;
    const d = evt.data;
    if (d.tokensIn) tokensIn += d.tokensIn as number;
    if (d.tokensOut) tokensOut += d.tokensOut as number;
    if (d.cost) cost += d.cost as number;
    const turn = d.turnUsage as { cacheRead?: number; cacheWrite?: number } | undefined;
    if (turn) {
      if (turn.cacheRead) cacheRead += turn.cacheRead;
      if (turn.cacheWrite) cacheWrite += turn.cacheWrite;
    }
    const ctx = d.contextUsage as { tokens?: number | null; contextWindow?: number } | undefined;
    if (ctx) {
      if (ctx.tokens != null) contextTokens = ctx.tokens;
      if (ctx.contextWindow) contextWindow = ctx.contextWindow;
    }
  }

  if (!found) return null;
  const updates: Partial<DashboardSession> = { tokensIn, tokensOut, cacheRead, cacheWrite, cost };
  if (contextTokens !== undefined) updates.contextTokens = contextTokens;
  if (contextWindow !== undefined) updates.contextWindow = contextWindow;
  return updates;
}

/**
 * Per-event `status`/`currentTool`/`model` deltas.
 *
 * `hasPendingPrompt` folds the PromptBus registry into the derivation: when the
 * event-derived update would leave `currentTool` empty and the session has ≥1
 * unanswered prompt, `"ask_user"` is written instead. A live tool always wins —
 * `tool_execution_start{bash}` writes `bash` and the flag is not consulted
 * (D3). With `hasPendingPrompt: false` the output is byte-identical to the
 * pre-change behaviour (R9).
 *
 * Pure by construction: no gateway, no session manager, no socket. The caller
 * decides when the flag applies (live events only — never during replay, see
 * D4/D1 in change: restore-ask-user-tool-state-on-reconnect).
 */
export function extractSessionUpdates(
  event: DashboardEvent,
  hasPendingPrompt = false,
  replayed = false,
): SessionUpdates | null {
  // The bridge register carries the CURRENT model/thinking level. Historical
  // selections must remain in the transcript, not replace that live snapshot.
  if (replayed && event.eventType === "model_select") return null;
  const updates = extractRawSessionUpdates(event);
  // The size before a compaction is stale; pi reports the new one with the next turn. A replayed
  // compaction may predate the stored size, so it leaves that alone. See issue #1463.
  if (event.eventType === "session_compact" && !replayed) return { ...updates, contextTokens: null };
  if (!updates || !hasPendingPrompt) return updates;
  // Fold only when the derived update would clear the field. `currentTool`
  // absent from the update (e.g. model_select) means "unchanged" — not "empty".
  if ("currentTool" in updates && !updates.currentTool) {
    return { ...updates, currentTool: "ask_user" };
  }
  return updates;
}

/** A nested tool event carries a non-empty string `parentToolCallId`. */
function isNestedToolEvent(event: DashboardEvent): boolean {
  const parent = event.data.parentToolCallId;
  return typeof parent === "string" && parent !== "";
}

function extractRawSessionUpdates(event: DashboardEvent): SessionUpdates | null {
  switch (event.eventType) {
    case "agent_start":
      return { status: "streaming", currentTool: null };

    case "agent_end":
      return { status: "idle", currentTool: null };

    // Compaction start/end. `SessionStatus` has no compacting member, so the
    // state rides a dedicated boolean the reload dispatcher reads to refuse a
    // mid-compaction reload. Both events are already forwarded by the bridge
    // (`session_before_compact` pass-through, `session_compact` enriched), so
    // no new protocol message is needed — only the derivation.
    // See change: fix-out-of-band-reload.
    case "session_before_compact":
      return { compacting: true };

    case "session_compact":
      return { compacting: false };

    // pi >= 0.84.3 reports a compaction that failed or was aborted. Without
    // this arm the `compacting` latch set by `session_before_compact` never
    // clears on the failure path, and the reload dispatcher refuses every
    // later reload for the session. The 0.85.1 lockstep floor guarantees pi
    // emits it, so the arm needs no version gate.
    case "session_compact_failed":
      return { compacting: false };

    // pi >= 0.84.4 brackets a BLOCKING extension UI prompt (`ctx.ui`). While
    // pi is parked on one, the agent is not working — reuse the existing
    // input-requested surface rather than leaving the last tool name up.
    // `status` is deliberately untouched: a UI prompt is not a run boundary.
    case "ui_prompt_start":
      return { currentTool: "ask_user" };

    case "ui_prompt_end":
      return { currentTool: null };

    // Nested calls (pi codemode / `ctx.executeTool`) carry `parentToolCallId`
    // and never touch `currentTool`: it tracks the model-issued call only.
    // See change: render-nested-tool-calls (D2).
    case "tool_execution_start":
      if (isNestedToolEvent(event)) return null;
      return { currentTool: (event.data.toolName as string) ?? null };

    case "tool_execution_end":
      if (isNestedToolEvent(event)) return null;
      return { currentTool: null };

    case "model_select": {
      const model = event.data.model as { provider?: string; id?: string } | undefined;
      if (model?.provider && model?.id) {
        const updates: SessionUpdates = { model: `${model.provider}/${model.id}` };
        const thinkingLevel = event.data.thinkingLevel as string | undefined;
        if (thinkingLevel !== undefined) {
          updates.thinkingLevel = thinkingLevel;
        }
        return updates;
      }
      return null;
    }

    // Flow / architect events are NOT extracted here. Per change
    // pluginize-flows-via-registry, flows-plugin owns its own state
    // derivation in the browser via useSessionEvents + plugin-internal
    // contexts. The dashboard server has zero flow knowledge.

    default:
      return null;
  }
}

/**
 * Reconcile a session's stored status against bridge-reported agent liveness.
 *
 * Deliberately NOT an arm of `extractSessionUpdates`: a reconcile needs the
 * session's CURRENT status, which the event-keyed extractor does not have, and
 * keeping it off the event path is what keeps run-boundary semantics (unread,
 * naming, retry disposition) anchored to real `agent_start`/`agent_end` only
 * (design D2/D3). Pure: two values in, a partial update or `null` out.
 *
 * The domain is the full `SessionStatus`, and the table is deliberately narrow
 * (design D9):
 *
 * | current     | `false`               | `true`        |
 * |-------------|-----------------------|---------------|
 * | `streaming` | → `idle` (the fix)    | inert         |
 * | `idle`      | inert                 | → `streaming` |
 * | `active`    | inert (resting state) | → `streaming` |
 * | `ended`     | inert (terminal)      | inert         |
 *
 * The two directions are asymmetric on purpose: `→ idle` clears `currentTool`
 * because a stopped agent cannot be inside a tool; `→ streaming` leaves it
 * alone because a running agent may well be (D4).
 *
 * See change: fix-stuck-streaming-status-latch.
 */
export function reconcileAgentLiveness(
  currentStatus: SessionStatus | undefined,
  agentRunning: boolean,
): SessionUpdates | null {
  // Terminal sessions are never reconciled in either direction — a beat racing
  // teardown must not resurrect one.
  if (currentStatus === "ended") return null;
  if (agentRunning) {
    if (currentStatus === "idle" || currentStatus === "active") {
      return { status: "streaming" };
    }
    return null;
  }
  if (currentStatus === "streaming") {
    return { status: "idle", currentTool: null };
  }
  return null;
}

/**
 * Activity-event allowlist for `session.lastActivityAt` stamping.
 *
 * Returns `true` for event types that represent user-or-agent action
 * (the kind of thing a human would call "this session did something"),
 * and `false` for plumbing/heartbeat/UI-state noise.
 *
 * The allowlist is deliberately narrow. Adding a new pi event type that
 * a user would consider "activity" requires adding it here.
 *
 * See change: session-card-last-activity-badge (design.md § "Activity-event allowlist").
 */
const ACTIVITY_EVENT_TYPES: ReadonlySet<string> = new Set([
  // User input
  "prompt_send",
  // Assistant message lifecycle
  "message_start",
  "message_end",
  "turn_end",
  // Tool execution
  "tool_execution_start",
  "tool_execution_end",
  // Agent lifecycle
  "agent_start",
  "agent_end",
  // Bash command output
  "bash_output",
]);
// Note: flow / architect events used to live in this allowlist but the
// classification of "is this user-visible activity?" is plugin business.
// The plugin marks activity via its own session-state-derived signal
// (e.g. lastActivityAt stamping based on its own plugin slice). For now,
// the simpler tool/agent/message events are sufficient to keep
// `lastActivityAt` accurate; if a flow that does no other tool calls
// fails to bump activity, the user can re-add the events here behind a
// generic predicate like `isPluginActivityEvent` exposed by plugin-runtime.
// See change: pluginize-flows-via-registry.

export function isActivityEvent(eventType: string): boolean {
  return ACTIVITY_EVENT_TYPES.has(eventType);
}

/**
 * Snapshot of the session fields the unread classifier needs.
 * Pulled out of `DashboardSession` to keep the helper testable without
 * constructing a full session object.
 */
export interface UnreadTriggerSnapshot {
  status?: SessionStatus;
  currentTool?: string | null;
}

/**
 * Pure classifier: should the given event flip a session to `unread: true`?
 *
 * Triggers (per change: session-card-unread-stripes):
 *   1. status transition `streaming` -> `idle` or `streaming` -> `active`
 *      (turn finished)
 *   2. `currentTool` becomes `"ask_user"` (input requested)
 *   3. `agent_end` event whose payload's `error` field is truthy
 *
 * Anything else (assistant message_end, tool_execution_*, model_select,
 * git/process noise) returns false. This is intentionally narrower than
 * `isActivityEvent` — unread is for moments that demand the user’s eyes,
 * not every tick of work.
 *
 * The caller is responsible for the "not currently viewed" gate — this
 * helper is concerned only with whether the event semantically qualifies.
 */
export function isUnreadTrigger(
  eventType: string,
  before: UnreadTriggerSnapshot,
  after: UnreadTriggerSnapshot,
  payload?: unknown,
): boolean {
  // Trigger 1: streaming -> idle | active (turn fully finished)
  if (
    before.status === "streaming" &&
    (after.status === "idle" || after.status === "active")
  ) {
    return true;
  }

  // Trigger 2: currentTool flips to "ask_user"
  if (after.currentTool === "ask_user" && before.currentTool !== "ask_user") {
    return true;
  }

  // Trigger 3: agent_end with error
  if (eventType === "agent_end") {
    const data = (payload as { error?: unknown } | undefined) ?? undefined;
    if (data && data.error) return true;
  }

  return false;
}

/** Why a session became unread. See change: add-review-rows-to-question-stack. */
export type UnreadReason = "turn_end" | "crash" | "input";

/** True when the LAST assistant message (past trailing `toolResult` etc.) ended with `stopReason: "error"`. */
function lastAssistantErrored(messages: unknown): boolean {
  if (!Array.isArray(messages)) return false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; stopReason?: unknown } | null | undefined;
    if (m?.role === "assistant") return m.stopReason === "error";
  }
  return false;
}

/**
 * Pure classifier for the reason stamped next to `unread`.
 *
 * `crash`: `agent_end` whose (object) payload has a truthy `error`, or whose
 * LAST assistant message — scanning backward past trailing non-assistant
 * entries such as `toolResult` — has `stopReason: "error"`.
 * `input`: `currentTool` is `ask_user` after the event. Else `turn_end`.
 * Payload is untrusted: anything non-object is not a crash.
 */
export function classifyUnreadReason(
  eventType: string,
  after: UnreadTriggerSnapshot,
  payload?: unknown,
): UnreadReason {
  if (eventType === "agent_end" && typeof payload === "object" && payload !== null) {
    const data = payload as { error?: unknown; messages?: unknown };
    if (data.error || lastAssistantErrored(data.messages)) return "crash";
  }
  return after.currentTool === "ask_user" ? "input" : "turn_end";
}
