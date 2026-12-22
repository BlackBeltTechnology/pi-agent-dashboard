/**
 * Member drill-down adapter: a team member's recorded activity as `MinimalChatView`
 * entries. Two sources, both read-only: the member session's event stream (session-backed)
 * and the subagent state the subagents plugin keeps on the lead session (in-process, by
 * `childAgentId`). Pure and defensive: malformed input is skipped, never thrown on.
 * See change: agent-teams-docked-panel (pattern: flows `FlowAgentDetail`).
 */
import type { MinimalChatEntry, MinimalChatMeta, MinimalChatStatus } from "@blackbelt-technology/pi-dashboard-client-utils/minimal-chat";
import type { MemberStatus } from "../shared/types.js";

export interface HistoryEvent {
  eventType: string;
  data?: Record<string, unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** The text of a message or tool result: a plain string, or its `text` blocks. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is Record<string, unknown> => isRecord(b) && b.type === "text")
    .map((b) => str(b.text))
    .join("");
}

/** Text the member RECEIVED (a prompt, a mail), as a Markdown quote: the entry kinds have no sender. */
const quoted = (text: string): string => text.replace(/^/gm, "> ");

/** One block of an assistant message; tool calls come from the tool events instead. */
function blockEntry(block: unknown): MinimalChatEntry | undefined {
  if (!isRecord(block)) return undefined;
  if (block.type === "thinking" && str(block.thinking).trim()) return { kind: "thinking", text: str(block.thinking) };
  if (block.type === "text" && str(block.text).trim()) return { kind: "text", text: str(block.text) };
  return undefined;
}

function assistantEntries(msg: Record<string, unknown>): MinimalChatEntry[] {
  const blocks = typeof msg.content === "string" ? [{ type: "text", text: msg.content }] : Array.isArray(msg.content) ? msg.content : [];
  const out = blocks.map(blockEntry).filter((e): e is MinimalChatEntry => e !== undefined);
  if (msg.stopReason === "error" && str(msg.errorMessage)) out.push({ kind: "error", text: str(msg.errorMessage) });
  return out;
}

function messageEntries(msg: Record<string, unknown>): MinimalChatEntry[] {
  if (msg.role === "assistant") return assistantEntries(msg);
  const received = msg.role === "user" || (msg.role === "custom" && msg.display !== false);
  const text = received ? textOf(msg.content) : "";
  return text.trim() ? [{ kind: "text", text: quoted(text) }] : [];
}

const toolOutput = (result: unknown): unknown => (isRecord(result) && Array.isArray(result.content) ? textOf(result.content) : result);

/** Finished messages and tool calls of a session, in order. */
export function entriesFromEvents(events: readonly HistoryEvent[]): MinimalChatEntry[] {
  const out: MinimalChatEntry[] = [];
  const toolAt = new Map<string, number>();
  const finishTool = (data: Record<string, unknown>): void => {
    const at = toolAt.get(str(data.toolCallId)) ?? -1;
    const started = out[at];
    if (started?.kind === "tool") out[at] = { ...started, output: toolOutput(data.result), isError: data.isError === true };
  };
  for (const { eventType, data } of events) {
    // A nested call (it has a parent) belongs to its root's card in the member's own chat.
    if (!data || str(data.parentToolCallId)) continue;
    if (eventType === "message_end" && isRecord(data.message)) out.push(...messageEntries(data.message));
    else if (eventType === "tool_execution_start") {
      if (str(data.toolCallId)) toolAt.set(str(data.toolCallId), out.length);
      out.push({ kind: "tool", toolName: str(data.toolName) || "unknown", input: data.args });
    } else if (eventType === "tool_execution_end") finishTool(data);
  }
  return out;
}

/** What this plugin reads of the subagents plugin's per-session state (`Map<agentId, …>`). */
interface SubagentLike {
  entries?: unknown;
  status?: unknown;
  modelName?: unknown;
  durationMs?: unknown;
  tokens?: unknown;
  result?: unknown;
}

export interface MemberHistory {
  entries: MinimalChatEntry[];
  meta?: MinimalChatMeta;
  /** Closing summary (Markdown). */
  summary?: string;
}

const ENTRY_KINDS = new Set(["text", "thinking", "error"]);

function subagentEntry(e: unknown): MinimalChatEntry | undefined {
  if (!isRecord(e)) return undefined;
  if (e.kind === "tool") return { kind: "tool", toolName: str(e.toolName) || "unknown", input: e.input, output: e.output, isError: e.isError === true };
  if (e.kind === "retry") return { kind: "error", text: str(e.text) };
  return ENTRY_KINDS.has(str(e.kind)) ? { kind: e.kind as "text" | "thinking" | "error", text: str(e.text) } : undefined;
}

/** History of an in-process member, `undefined` while the subagents plugin has nothing for it. */
export function historyFromSubagent(state: unknown, childAgentId: string): MemberHistory | undefined {
  const sub = state instanceof Map ? (state.get(childAgentId) as SubagentLike | undefined) : undefined;
  if (!isRecord(sub)) return undefined;
  const tokens = isRecord(sub.tokens) ? { input: Number(sub.tokens.input) || 0, output: Number(sub.tokens.output) || 0 } : undefined;
  return {
    entries: (Array.isArray(sub.entries) ? sub.entries : []).map(subagentEntry).filter((e): e is MinimalChatEntry => e !== undefined),
    meta: {
      ...(str(sub.modelName) ? { modelName: str(sub.modelName) } : {}),
      ...(tokens ? { tokens } : {}),
      ...(typeof sub.durationMs === "number" && Number.isFinite(sub.durationMs) ? { durationMs: sub.durationMs } : {}),
    },
    ...(str(sub.result).trim() ? { summary: str(sub.result) } : {}),
  };
}

const CHAT_STATUS: Readonly<Record<MemberStatus, MinimalChatStatus>> = {
  spawning: "pending",
  idle: "complete",
  busy: "running",
  shutdown_pending: "running",
  disconnected: "blocked",
  gone: "stopped",
  failed: "error",
};

/** Header status of the drill-down; a status a newer core adds reads as pending. */
export function chatStatusOf(status: string): MinimalChatStatus {
  return Object.hasOwn(CHAT_STATUS, status) ? CHAT_STATUS[status as MemberStatus] : "pending";
}
