/**
 * State replay — synthesizes dashboard events from pi session entries
 * so the browser can rebuild the chat view after a reconnect or DB reset.
 */

import {
  BTW_ENTRY_TYPE,
  BTW_STATE_EVENT,
  type BtwStateSnapshot,
  computeBtwStaleness,
  emptyBtwState,
  foldBtwEntries,
  toBtwThreadView,
} from "./btw.js";
import type { EventForwardMessage } from "./protocol.js";
import { drainableEntryUsage, type EntryUsage, usageToTotals } from "./usage-totals.js";

/**
 * Convert pi session entries (from ctx.sessionManager.getBranch())
 * into dashboard event_forward messages that the event reducer can process.
 *
 * Only generates the minimal events needed to rebuild the chat view:
 * - message_start for user messages
 * - message_update + message_end for assistant messages
 * - tool_execution_start / tool_execution_end for tool calls
 * - model_select for model changes
 *
 * NOTE on entryId (per change: fix-per-message-fork):
 * Replay reads from the persisted JSONL, so each entry already has a
 * stable `id`. We attach it directly as `entryId` on both `message_start`
 * (user) and `message_end` (assistant) events. Replay therefore does NOT
 * need to emit an `entry_persisted` follow-up — the back-fill protocol
 * exists to bridge a timing gap that only happens for LIVE pi events on
 * pi 0.69+, where the bridge sees `message_start` before pi has assigned
 * the entry id. Replay has no such gap.
 */
/**
 * @param knownContextWindow Optional override for the context window size,
 *   typically `session.contextWindow` from `.meta.json` (which was persisted
 *   from a live `turn_end` event). When provided, it is used in place of the
 *   `inferContextWindow(modelId)` heuristic for every synthesized
 *   `stats_update` event. The heuristic ignores Sonnet's 1M variant and
 *   pins Claude to 200k, so passing the persisted value avoids a brief
 *   200k flicker on reload before the next live `turn_end` arrives.
 * @param opts.liveTailOpen Set ONLY by a live bridge replaying its own
 *   running process: the open tool calls of the LAST assistant message are
 *   still executing, so the orphan-close skips them (no fabricated
 *   `session_ended` end). Earlier-message orphans are dead and still close.
 *   Default off — cold replays (disk, archive, retained) are unchanged.
 *   See change: fix-replay-fabricates-orphan-end-for-live-calls (D1, D2).
 * @param opts.replayEntryTypes Plugin-declared custom-entry types (enabled
 *   plugins' manifest `replayEntryTypes`) replayed as their recorded
 *   `{ seq, eventType, data }` protocol events, seq-sorted.
 * @param opts.hiddenEntryTypes Further declared types (disabled plugins) kept
 *   out of the generic custom paths but NOT replayed. Core names no plugin
 *   entry type. See change: update-flows-plugin (D3, G5).
 * @param opts.stats Optional out-param: `pluginEntriesReplayed` += emitted
 *   declared-entry events (health counter).
 * @param opts.btwEntries All session entries (not only the branch) for the
 *   session-scoped side-thread fold. Default: `entries`. Core-reserved
 *   `dashboard.btw` entries never emit `custom_entry`; when any is present a
 *   single `btw_state` snapshot event is appended.
 *   See change: add-btw-side-thread (design D3).
 */
export function replayEntriesAsEvents(
  sessionId: string,
  entries: any[],
  knownContextWindow?: number,
  opts?: {
    liveTailOpen?: boolean;
    replayEntryTypes?: Iterable<string>;
    hiddenEntryTypes?: Iterable<string>;
    stats?: { pluginEntriesReplayed: number };
    btwEntries?: readonly unknown[];
  },
): EventForwardMessage[] {
  const messages: EventForwardMessage[] = [];
  const openToolCalls = new Set<string>(); // track tool calls without results
  // toolCall ids of the most recent assistant message (the live tail).
  let lastAssistantToolCallIds = new Set<string>();
  // Plugin-declared entry records (e.g. the flows plugin's persisted runs).
  // Collected during the loop, then emitted sorted by seq so a plugin's
  // idempotent reducer rebuilds identically to the live path.
  // See change: replay-persisted-flow-runs; update-flows-plugin (D3).
  const replayTypes = new Set<string>(opts?.replayEntryTypes ?? []);
  const hiddenTypes = new Set<string>([...replayTypes, ...(opts?.hiddenEntryTypes ?? []), BTW_ENTRY_TYPE]);
  replayTypes.delete(BTW_ENTRY_TYPE); // core-reserved: never a plugin replay record
  const pluginEntryRecords: Array<{ seq: number; eventType: string; data: unknown; ts: number }> = [];

  let currentModel = "";

  for (const entry of entries) {
    if (!entry || !entry.type) continue;
    const ts = entry.timestamp ? new Date(entry.timestamp).getTime() : Date.now();

    if (entry.type === "model_change") {
      currentModel = entry.modelId ?? "";
    }

    // Declared plugin entry: { seq, eventType, data, ...extra }. eventType is
    // already the dashboard protocol name — re-forward verbatim, no re-map;
    // extra fields (e.g. a run id) are ignored. Malformed records skipped.
    // The generic custom-entry arms below never claim a hidden type.
    if (entry.type === "custom" && replayTypes.has(entry.customType)) {
      const rec = entry.data as { seq?: unknown; eventType?: unknown; data?: unknown } | undefined;
      if (rec && typeof rec.eventType === "string") {
        pluginEntryRecords.push({
          seq: typeof rec.seq === "number" ? rec.seq : 0,
          eventType: rec.eventType,
          data: rec.data,
          ts,
        });
      }
    }

    // Custom MESSAGE entry (pi.sendMessage({customType, content, display}))
    // — change: render-inline-reasoning-and-custom-entries. Synthesizes the
    // same message_end the live path forwards, so the reducer's role=custom
    // arm builds the identical row. EXACT `display === false` exclusion (D5):
    // pi normalizes content but NOT display, so an untyped extension omitting
    // the flag yields undefined — which RENDERS (absent flag = meant to be
    // seen). Skipping on falsy would silently hide those. Plugin-declared
    // types are excluded for parity with the entry arm (label-spoofing guard).
    if (
      entry.type === "custom_message" &&
      entry.display !== false &&
      !hiddenTypes.has(entry.customType)
    ) {
      messages.push(makeEvent(sessionId, "message_end", ts, {
        message: {
          role: "custom",
          customType: entry.customType,
          content: entry.content ?? [],
          display: entry.display,
          details: entry.details,
        },
        entryId: entry.id,
      }));
    }

    // Generic custom ENTRY (pi.appendEntry) — same change. Synthesizes the
    // `custom_entry` protocol event the bridge forwards live, so replay and
    // live reduce into the same row shape. Plugin-declared types take their
    // seq-sorted path above (or stay hidden) and never reach this arm.

    if (entry.type === "message" && entry.message) {
      const msg = entry.message;

      if (msg.role === "user") {
        messages.push(makeEvent(sessionId, "message_start", ts, { message: msg, entryId: entry.id }));
      }

      if (msg.role === "assistant") {
        const content = Array.isArray(msg.content) ? msg.content : [];
        lastAssistantToolCallIds = new Set<string>();
        // Emit tool_execution_start for each tool call
        for (const part of content) {
          if (part.type === "toolCall") {
            messages.push(makeEvent(sessionId, "tool_execution_start", ts, {
              toolCallId: part.id,
              toolName: part.name,
              args: typeof part.arguments === "string"
                ? tryParseJson(part.arguments)
                : part.arguments,
            }));
            openToolCalls.add(part.id);
            lastAssistantToolCallIds.add(part.id);
          }
        }
        // Emit message_update (sets streamingText) then message_end (finalizes)
        messages.push(makeEvent(sessionId, "message_update", ts, { message: msg }));
        messages.push(makeEvent(sessionId, "message_end", ts, { message: msg, entryId: entry.id }));

        // Emit stats_update if usage data is present
        const usage = msg.usage as Record<string, unknown> | undefined;
        if (usage) {
          const totalTokens = usage.totalTokens as number | undefined;
          // Same normalization as the JSONL reader, so replayed and derived
          // totals agree. See change: count-non-message-usage.
          const t = usageToTotals(usage);
          const statsData: Record<string, unknown> = {
            tokensIn: t.tokensIn,
            tokensOut: t.tokensOut,
            cost: t.cost,
            turnUsage: {
              input: t.tokensIn,
              output: t.tokensOut,
              cacheRead: t.cacheRead,
              cacheWrite: t.cacheWrite,
            },
          };
          // Include context usage estimate from totalTokens
          if (totalTokens && totalTokens > 0) {
            statsData.contextUsage = {
              tokens: totalTokens,
              contextWindow: knownContextWindow ?? inferContextWindow(currentModel),
            };
          }
          messages.push(makeEvent(sessionId, "stats_update", ts, statsData));
        }
      }

      // Tool results: toolCallId and toolName are at the message level
      // Structure: { role: "toolResult", toolCallId, toolName, content: [{type:"text",text:"..."}], isError }
      if (msg.role === "toolResult" && msg.toolCallId) {
        const resultText = Array.isArray(msg.content)
          ? msg.content
              .filter((c: any) => c.type === "text")
              .map((c: any) => c.text)
              .join("")
          : typeof msg.content === "string" ? msg.content : "";
        // Extract image content blocks if present
        const imageBlocks = Array.isArray(msg.content)
          ? msg.content.filter((c: any) => c.type === "image" && c.data && c.mimeType)
          : [];
        const eventData: Record<string, unknown> = {
          toolCallId: msg.toolCallId,
          toolName: msg.toolName ?? "unknown",
          result: resultText,
          isError: msg.isError ?? false,
        };
        if (imageBlocks.length > 0) {
          eventData.images = imageBlocks.map((c: any) => ({ data: c.data, mimeType: c.mimeType }));
        }
        // Include tool details (e.g. AgentDetails from pi-subagents) if present
        if (msg.details && typeof msg.details === "object") {
          eventData.details = msg.details;
        }
        // pi ≥0.99 nested-call record (codemode / ctx.executeTool): nested calls
        // write no transcript entries, so this record is the only replay trace.
        // See change: render-nested-tool-calls.
        if (msg.nestedCalls && typeof msg.nestedCalls === "object") {
          eventData.nestedCalls = msg.nestedCalls;
        }
        // pi >= 1.1.0 records the execution time on the tool-result message; carry
        // it (same finite, >= 0 guard as the reducer) so a reloaded session shows
        // the live duration. See change: update-pi-core-1-1-adopt-apis.
        if (typeof msg.durationMs === "number" && Number.isFinite(msg.durationMs) && msg.durationMs >= 0) {
          eventData.durationMs = msg.durationMs;
        }
        messages.push(makeEvent(sessionId, "tool_execution_end", ts, eventData));
        openToolCalls.delete(msg.toolCallId);
      }

      // Tool-result usage (codemode models.classify()/generateImages()):
      // kind-marked stats only. Tool results NEVER emit `message_end` here —
      // that invariant keeps the bridge's register-time replay from
      // re-counting tool-result usage on the server, whose live source is the
      // forwarded tool-result `message_end`. See change: count-non-message-usage.
      if (msg.role === "toolResult" && msg.usage && typeof msg.usage === "object") {
        messages.push(makeNonTurnStats(sessionId, ts, { kind: "tool", usage: msg.usage }));
      }
    }

    // Non-message usage (`usage` entries, compaction / branch-summary usage):
    // kind-marked stats_update WITHOUT contextUsage, so hydration totals
    // include every kind while the gauge stays assistant-driven.
    // See change: count-non-message-usage.
    const entryUsage = drainableEntryUsage(entry);

    // Persisted compaction entry — change: replay-compaction-boundary.
    // Synthesizes the same `session_compact` event the bridge forwards live, so
    // a cold replay renders the divider the live path rendered. Metadata is
    // deliberately NOT fabricated: the entry carries no `reason`/`willRetry`,
    // and the reducer's existing guard renders a metadata-free (legacy)
    // divider. `summary` is LLM-context text, not transcript content, so it is
    // never emitted. Positioned by iteration order (the entry's own place in
    // the branch), like every other arm.
    if (entry.type === "compaction") {
      messages.push(makeEvent(sessionId, "session_compact", ts, {}));
    }
    if (entryUsage) {
      messages.push(makeNonTurnStats(sessionId, ts, entryUsage));
    }

    if (entry.type === "model_change") {
      messages.push(makeEvent(sessionId, "model_select", ts, {
        type: "model_select",
        model: { provider: entry.provider, id: entry.modelId },
      }));
    }

    if (entry.type === "custom" && !hiddenTypes.has(entry.customType)) {
      messages.push(makeEvent(sessionId, "custom_entry", ts, {
        customType: entry.customType,
        data: entry.data,
        entryId: entry.id,
      }));
    }
  }

  // Close any orphaned tool calls (agent killed mid-execution).
  //
  // Indexed rather than re-scanned per orphan. The previous `messages.find`
  // inside this loop was O(orphans × messages): measured 175 ms at 5k orphans,
  // 785 ms at 10k, 2.8 s at 20k — clean quadratic. That was tolerable while the
  // only input was a pi-written local file parsed inside the load worker; a
  // RETAINED REMOTE transcript is bridge-controlled bytes replayed on the event
  // loop, where the same curve is a whole-dashboard stall. Output is unchanged
  // — `find` returns the FIRST match and a Map keyed on first-write does too.
  // See change: serve-retained-remote-transcripts.
  const startByToolCallId = new Map<string, (typeof messages)[number]>();
  if (openToolCalls.size > 0) {
    for (const m of messages) {
      if (m.event.eventType !== "tool_execution_start") continue;
      const id = (m.event.data as any)?.toolCallId;
      if (typeof id === "string" && !startByToolCallId.has(id)) startByToolCallId.set(id, m);
    }
  }
  for (const toolCallId of openToolCalls) {
    // Still executing in the live process — never fabricate its end.
    if (opts?.liveTailOpen && lastAssistantToolCallIds.has(toolCallId)) continue;
    const startEvent = startByToolCallId.get(toolCallId);
    const ts = startEvent ? startEvent.event.timestamp : Date.now();
    // An orphan is a call the session DIED holding, so it closes as an error
    // carrying the same marker the server-side live heal writes. Closing it as
    // `{result:"", isError:false}` rendered a killed call as a successful empty
    // result, contradicting the live view of the same call.
    // See change: heal-orphaned-tool-cards-on-session-end (design D7).
    messages.push(makeEvent(sessionId, "tool_execution_end", ts, {
      toolCallId,
      toolName: (startEvent?.event.data as any)?.toolName ?? "unknown",
      result: "parent session ended",
      isError: true,
      healedBy: "session_ended",
    }));
  }

  // Emit declared plugin records sorted by seq (defensive: file order already
  // matches seq, but parallel producers emit concurrently). Appended after
  // message replay — plugin and message reducers are independent, so relative
  // order does not matter; only seq order WITHIN plugin records does.
  pluginEntryRecords.sort((a, b) => a.seq - b.seq);
  for (const rec of pluginEntryRecords) {
    messages.push(makeEvent(sessionId, rec.eventType, rec.ts, (rec.data ?? {}) as Record<string, unknown>));
  }
  if (opts?.stats) opts.stats.pluginEntriesReplayed += pluginEntryRecords.length;

  const btwSnapshot = replayBtwSnapshot(opts?.btwEntries ?? entries, entries);
  if (btwSnapshot) {
    messages.push(makeEvent(sessionId, BTW_STATE_EVENT, Date.now(), { state: btwSnapshot }));
  }

  return messages;
}

/**
 * Fold side-thread records into one snapshot, or null when the session has
 * none. `branch` feeds staleness. See change: add-btw-side-thread (D3, D5).
 */
export function replayBtwSnapshot(allEntries: readonly unknown[], branch: readonly unknown[]): BtwStateSnapshot | null {
  const any = allEntries.some((e: any) => e && e.type === "custom" && e.customType === BTW_ENTRY_TYPE);
  if (!any) return null;
  const { thread, unknownVersion } = foldBtwEntries(allEntries);
  return {
    ...emptyBtwState(),
    thread: toBtwThreadView(thread),
    staleness: thread ? computeBtwStaleness(thread.seed, branch) : null,
    ...(unknownVersion ? { unknownVersion: true } : {}),
  };
}

function makeEvent(
  sessionId: string,
  eventType: string,
  timestamp: number,
  data: Record<string, unknown>,
): EventForwardMessage {
  return {
    type: "event_forward",
    sessionId,
    event: {
      eventType,
      timestamp,
      data: { type: eventType, ...data },
    },
  };
}

/** Kind-marked `stats_update` for non-assistant usage — never carries `contextUsage`. */
function makeNonTurnStats(sessionId: string, ts: number, u: EntryUsage): EventForwardMessage {
  const t = usageToTotals(u.usage);
  return makeEvent(sessionId, "stats_update", ts, {
    usageKind: u.kind,
    tokensIn: t.tokensIn,
    tokensOut: t.tokensOut,
    cost: t.cost,
    turnUsage: { input: t.tokensIn, output: t.tokensOut, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite },
  });
}

function tryParseJson(s: string): Record<string, unknown> {
  try { return JSON.parse(s); } catch { return {}; }
}

/** Infer context window size from model ID */
function inferContextWindow(modelId: string): number {
  const id = modelId.toLowerCase();
  if (id.includes("claude") && (id.includes("opus") || id.includes("sonnet") || id.includes("haiku"))) return 200_000;
  if (id.includes("gpt-4o")) return 128_000;
  if (id.includes("gpt-4")) return 128_000;
  if (id.includes("o1") || id.includes("o3") || id.includes("o4")) return 200_000;
  if (id.includes("gemini")) return 1_000_000;
  if (id.includes("deepseek")) return 128_000;
  return 200_000; // safe default
}
