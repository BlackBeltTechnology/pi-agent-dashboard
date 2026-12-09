// Part of the pi-blackhole fork; not upstream code.
/**
 * Unpaired-tool-call check, moved verbatim from upstream
 * `src/om/inline-compaction.ts` (`hasTrailingUnpairedToolCall`, :808) when that
 * file was dropped (design B2). The boundary consumer calls it over
 * `event.context.contextMessages` (an assistant tool call without a result must
 * not be compacted away). Pure; no pi imports.
 */

function getToolCallId(block: unknown): string | undefined {
  if (!block || typeof block !== "object") return undefined;
  const value = block as { type?: unknown; id?: unknown };
  return value.type === "toolCall" && typeof value.id === "string" ? value.id : undefined;
}

export function hasTrailingUnpairedToolCall(messages: unknown[]): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || typeof message !== "object") continue;

    const value = message as {
      role?: unknown;
      content?: unknown;
      stopReason?: unknown;
    };
    if (value.role !== "assistant") continue;

    // A non-array content means the model produced a text response and moved on;
    // any earlier unpaired tool calls were superseded by this turn.
    if (!Array.isArray(value.content)) return false;

    // Skip aborted/errored turns — Pi drops these from API replay and excludes
    // their tool calls from pending tracking (see pi-ai `transform-messages.js`).
    // Only the latest *successful* assistant tool batch can still be in flight.
    const stopReason = value.stopReason;
    if (stopReason === "error" || stopReason === "aborted") continue;

    const pending = new Set<string>();
    for (const block of value.content) {
      const id = getToolCallId(block);
      if (id) pending.add(id);
    }
    if (pending.size === 0) return false;

    for (let resultIndex = index + 1; resultIndex < messages.length; resultIndex += 1) {
      const result = messages[resultIndex];
      if (!result || typeof result !== "object") continue;
      const resultValue = result as { role?: unknown; toolCallId?: unknown };
      if (resultValue.role === "toolResult" && typeof resultValue.toolCallId === "string") {
        pending.delete(resultValue.toolCallId);
      }
    }

    // A later assistant message proves any older unmatched call was superseded,
    // not still executing. Only the newest assistant tool batch can be in flight.
    return pending.size > 0;
  }

  return false;
}
