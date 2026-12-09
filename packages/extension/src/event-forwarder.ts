import type { EventForwardMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

/**
 * Extract only JSON-serializable fields from an event object.
 * Strips functions, AbortSignals, and other non-serializable values.
 */
function extractSerializable(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) {
      result[key] = value;
      continue;
    }
    if (typeof value === "function") continue;
    if (value instanceof AbortSignal) continue;
    if (typeof value === "object" && "aborted" in (value as object)) continue;
    result[key] = value;
  }
  return result;
}

/**
 * Map a pi event object to an event_forward protocol message.
 */
export function mapEventToProtocol(
  sessionId: string,
  piEvent: Record<string, unknown>,
): EventForwardMessage {
  const serializable = extractSerializable(piEvent);

  return {
    type: "event_forward",
    sessionId,
    event: {
      eventType: (piEvent.type as string) ?? "unknown",
      timestamp: Date.now(),
      data: serializable,
    },
  };
}

/**
 * Bridge forwarding policy for `session_compact`: return a shallow COPY of the
 * event with `compactionEntry` omitted. Every other top-level field is
 * preserved.
 *
 * The field carries pi >= 0.86's prompt-sections + tool-declaration
 * `systemMessage` checkpoint and the compaction `summary`; no dashboard
 * consumer reads either (the client renders the divider from the event's
 * presence and the badge from `reason`/`willRetry`/`estimatedPostCompactionTokens`;
 * the server only clears the `compacting` latch).
 *
 * Copy, never mutate: pi's `ExtensionRunner.emit` hands the SAME event object
 * to every subscribed handler, so `delete event.compactionEntry` would strip the
 * field from unrelated extensions too. Applied at the bridge's `session_compact`
 * forwarding site — NOT inside {@link mapEventToProtocol}, which stays generic
 * over every forwarded event type.
 *
 * See OpenSpec change: filter-system-role-message-forwarding (D6/D7).
 */
export function redactCompactionEntry(
  event: Record<string, unknown>,
): Record<string, unknown> {
  const forwarded: Record<string, unknown> = { ...event };
  delete forwarded.compactionEntry;
  return forwarded;
}

/** Shallow copy of `event` without `keys`. */
function omitKeys(event: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...event };
  for (const k of keys) delete copy[k];
  return copy;
}

/** Copy of `event` whose `preparation` object (copied one level) lacks `keys`. */
function omitPreparationKeys(event: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const prep = event.preparation;
  if (!prep || typeof prep !== "object" || Array.isArray(prep)) return event;
  return { ...event, preparation: omitKeys(prep as Record<string, unknown>, keys) };
}

/**
 * Bridge forwarding policy for pi 0.87+ `agent_before_settle`: a shallow COPY
 * without `context` (the boundary preview carries full message arrays, like
 * the never-forwarded `context` event) and without the `entries` boundary
 * drafts. No dashboard consumer reads them; the event itself has no status
 * effect. Copy, never mutate (shared event object).
 * See changes: update-pi-core-1-0-adopt-apis (D5), bound-bridge-event-payloads (D1).
 */
export function redactBeforeSettleContext(
  event: Record<string, unknown>,
): Record<string, unknown> {
  return omitKeys(event, ["context", "entries"]);
}

/**
 * `turn_end` without pi's boundary payload: `context` (preview with every
 * projected entry, image bytes included), `entries` (boundary drafts) and
 * `toolResults` (already forwarded via `message_end` / `tool_execution_end`).
 * Every consumer-read field stays. Copy, never mutate.
 * See change: bound-bridge-event-payloads (D1).
 */
export function redactTurnEndBoundary(event: Record<string, unknown>): Record<string, unknown> {
  return omitKeys(event, ["context", "entries", "toolResults"]);
}

/**
 * `session_before_compact` without its whole-branch arrays: `branchEntries`,
 * `preparation.messagesToSummarize`, `preparation.turnPrefixMessages`.
 * Copy, never mutate. See change: bound-bridge-event-payloads (D1).
 */
export function redactSessionBeforeCompact(event: Record<string, unknown>): Record<string, unknown> {
  return omitPreparationKeys(omitKeys(event, ["branchEntries"]), ["messagesToSummarize", "turnPrefixMessages"]);
}

/**
 * `session_before_tree` without `preparation.entriesToSummarize`.
 * Copy, never mutate. See change: bound-bridge-event-payloads (D1).
 */
export function redactSessionBeforeTree(event: Record<string, unknown>): Record<string, unknown> {
  const out = omitPreparationKeys(event, ["entriesToSummarize"]);
  return out === event ? { ...event } : out;
}
