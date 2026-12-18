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
function rowIdentity(m: ChatMessage): string | undefined {
  if (m.entryId) return `entry:${m.entryId}`;
  if (m.toolCallId) return `tool:${m.toolCallId}`;
  return undefined;
}

/** `{command, status}` of a commandFeedback row. */
function cmdArgs(m: ChatMessage): { command?: string; status?: string } | undefined {
  if (m.role !== "commandFeedback") return undefined;
  return (m as { args?: { command?: string; status?: string } }).args;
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
  const prefix =
    at <= 0
      ? []
      : heldRows.slice(0, at).filter((m) => {
          const k = rowIdentity(m);
          return k === undefined || !rebuiltKeys.has(k);
        });
  // Dashboard-only rows the view showed inside the rebuilt window (no
  // session-file identity, e.g. a `/reload` command_feedback the wipe dropped
  // from the store) stay, right after the identified row they followed.
  // Same row already in the rebuild (ids like `cmdfb-<n>` are positional, so
  // compare content too), or a pending command row the rebuild settled.
  const sameRow = (a: ChatMessage, b: ChatMessage) =>
    a.id === b.id && a.role === b.role && a.content === b.content && JSON.stringify(a.args) === JSON.stringify(b.args);
  const settled = new Set(
    rebuilt.messages
      .map((m) => cmdArgs(m))
      .filter((a) => a && (a.status === "completed" || a.status === "error"))
      .map((a) => a?.command),
  );
  const superseded = (m: ChatMessage) => {
    const a = cmdArgs(m);
    return !!a && (a.status === "started" || a.status === "deferred") && settled.has(a.command);
  };
  const after = new Map<string | undefined, ChatMessage[]>();
  let lastKey: string | undefined;
  for (const m of heldRows.slice(Math.max(at, 0))) {
    const k = rowIdentity(m);
    if (k !== undefined) {
      if (rebuiltKeys.has(k)) lastKey = k;
      continue;
    }
    if (superseded(m) || rebuilt.messages.some((r) => sameRow(r, m))) continue;
    const list = after.get(lastKey) ?? [];
    list.push(m);
    after.set(lastKey, list);
  }
  if (prefix.length === 0 && after.size === 0) return rebuilt;
  const body: ChatMessage[] = [];
  for (const m of rebuilt.messages) {
    body.push(m);
    const k = rowIdentity(m);
    if (k !== undefined && after.has(k)) {
      body.push(...(after.get(k) ?? []));
      after.delete(k);
    }
  }
  for (const rest of after.values()) body.push(...rest);
  return { ...rebuilt, messages: [...prefix, ...body] };
}
