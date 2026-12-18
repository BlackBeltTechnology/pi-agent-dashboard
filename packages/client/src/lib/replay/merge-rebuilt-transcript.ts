/**
 * Merge a transcript rebuilt by a post-`session_state_reset` replay into the
 * transcript the view showed before the reset. Never shrinks the view.
 *
 * Identity is the session-file entry id (`entryId`, carried by replayed
 * `message_start`/`message_end`/`custom_*` events) or the `toolCallId` — never
 * the event `seq`, which a wipe re-numbers from 1. Rows the held view had
 * ABOVE the rebuilt window (older history loaded above the gap divider) stay
 * above it; the rebuilt rows win everywhere they overlap.
 *
 * See change: fix-reload-during-run (D6, task 5.2).
 */
import { HISTORY_GAP_ROW_ID } from "../chat/history-gap.js";
import type { ChatMessage, SessionState } from "../chat/event-reducer.js";

/** Stable session-file identity of a row, or undefined when it has none. */
export function rowIdentity(m: ChatMessage): string | undefined {
  if (m.entryId) return `entry:${m.entryId}`;
  if (m.toolCallId) return `tool:${m.toolCallId}`;
  return undefined;
}

export function mergeRebuiltTranscript(held: SessionState, rebuilt: SessionState): SessionState {
  // Nothing rebuilt: keep what was shown rather than blank the view.
  if (rebuilt.messages.length === 0) return held;
  const heldRows = held.messages.filter((m) => m.id !== HISTORY_GAP_ROW_ID);
  const rebuiltKeys = new Set<string>();
  let anchorKey: string | undefined;
  for (const m of rebuilt.messages) {
    const k = rowIdentity(m);
    if (!k) continue;
    rebuiltKeys.add(k);
    if (anchorKey === undefined) anchorKey = k;
  }
  if (anchorKey === undefined) return rebuilt;
  const at = heldRows.findIndex((m) => rowIdentity(m) === anchorKey);
  if (at <= 0) return rebuilt;
  const prefix = heldRows.slice(0, at).filter((m) => {
    const k = rowIdentity(m);
    return k === undefined || !rebuiltKeys.has(k);
  });
  return prefix.length === 0 ? rebuilt : { ...rebuilt, messages: [...prefix, ...rebuilt.messages] };
}
