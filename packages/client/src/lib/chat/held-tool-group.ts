/**
 * Which tool group the "Keep last" mode holds open, and the memory of what the
 * user folded or opened by hand while rows come and go.
 *
 * Pure: the chat view derives the held group from session state on every
 * render, so virtualization and session switches cannot lose it.
 * See change: keep-last-tool-call-open (design D2, D3b).
 */
import type { ChatMessage } from "./event-reducer.js";
import type { BurstItem, ToolBurstGroup } from "./group-tool-bursts.js";
import type { ChatItem, ToolCallGroup } from "./group-tool-calls.js";

/** Flatten burst items to their underlying `toolResult` messages (a ×N group → its members). */
export function underlyingCalls(items: ChatItem[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const it of items) {
    if ((it as ToolCallGroup).type === "group") out.push(...(it as ToolCallGroup).messages);
    else if ((it as ChatMessage).role === "toolResult") out.push(it as ChatMessage);
  }
  return out;
}

export const callKey = (m: ChatMessage): string => m.toolCallId ?? m.id;

function hasUserRowAfter(messages: readonly ChatMessage[], call: ChatMessage): boolean {
  const last = messages.findLast((m) => m.role === "user" || (m.role === "toolResult" && callKey(m) === callKey(call)));
  return last?.role === "user";
}

/**
 * Id of the burst to hold open, or undefined. `rows` are the display rows;
 * `messages` the raw session messages (display rows drop retried user rows,
 * which still separate turns). `ask_user` calls are ignored: their tool row is
 * replaced by the question card.
 */
export function heldToolGroupId(
  rows: readonly BurstItem[],
  messages: readonly ChatMessage[],
  runId: number | undefined,
  isToolVisible: (toolName: string) => boolean,
): string | undefined {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const items = (row as ToolBurstGroup).type === "burst" ? (row as ToolBurstGroup).items : [row as ChatItem];
    const last = underlyingCalls(items).findLast((m) => m.toolName !== "ask_user" && isToolVisible(m.toolName ?? ""));
    if (!last) continue;
    if ((row as ToolBurstGroup).type !== "burst") return undefined; // a bare ×N row is newest but never opened
    if (runId !== undefined && last.runId !== runId) return undefined;
    return hasUserRowAfter(messages, last) ? undefined : (row as ToolBurstGroup).id;
  }
  return undefined;
}

/** What the user folded or opened by hand in one session. In memory only. */
export interface ToolOpenMemory {
  /** Tool call id of a folded group's member → the run it was folded in. */
  folded: Map<string, number | undefined>;
  /** Tool call id → the row state the user last chose. */
  rows: Map<string, boolean>;
}

export const createToolOpenMemory = (): ToolOpenMemory => ({ folded: new Map(), rows: new Map() });

export function rememberGroupToggle(
  memory: ToolOpenMemory,
  callIds: readonly string[],
  runId: number | undefined,
  open: boolean,
): void {
  for (const id of callIds) {
    if (open) memory.folded.delete(id);
    else memory.folded.set(id, runId);
  }
}

/**
 * Did the user fold this group in the current run? An unknown current run (a
 * reconnect drops the marker) matches every stored fold, as it does for calls.
 */
export function isGroupFolded(memory: ToolOpenMemory, callIds: readonly string[], runId: number | undefined): boolean {
  return callIds.some((id) => memory.folded.has(id) && (runId === undefined || memory.folded.get(id) === runId));
}
