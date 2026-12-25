// Forked from pi-blackhole v0.6.0 src/core/drill-down.ts (MIT, © 2026 k0valik).
/**
 * Drill-down: resolve #N:path syntax to tool call file content.
 *
 * Phase 3 of recall-progressive-discovery.
 * Supports: #42:auth.ts (preview), #42:auth.ts:full (full content), #42:file (auto-select).
 *
 * Path matching notes:
 * - The regex uses $ anchor so lazy .+? consumes the full path — spaces, dots, and
 *   Windows drive-letter colons (C:\) all work correctly.
 * - One edge case: a file path literally ending in ":full" (e.g. C:\file:full)
 *   would be misinterpreted as the :full flag. This is extremely unlikely.
 * - Inline queries like "check #42:auth.ts" are NOT drill-down — the ^ anchor
 *   requires the entire query to be the drill-down pattern.
 */
import type { Message } from "@earendil-works/pi-ai";
import { isContentBearing, recallTextOf } from "./content.js";
import { loadAllMessages } from "./load-messages.js";
import { extractPath } from "./tool-args.js";

// ── Types ─────────────────────────────────────────────────────────────────

/** Lines a drill-down shows per page when the caller passes no limit. */
export const DRILLDOWN_PAGE_LINES = 30;

/**
 * Where a rendered drill-down body sits inside the stored payload. The recall
 * budget cap uses this to name the exact line a continuation should resume at
 * instead of an opaque `offset:limit` placeholder.
 */
export interface DrillDownPaging {
  /** 0-based index of the first body line rendered in `text`. */
  startLine: number;
  /**
   * Body lines rendered in `text` in full (before any response-budget
   * clipping). A line the 50KB byte cap cut off mid-line does not count — the
   * budget cap must never resume past a line the caller has not fully seen.
   */
  shownLines: number;
  /** Body lines available in the stored payload. */
  totalLines: number;
  /** Newlines in the header prefix of `text`, i.e. lines before the body. */
  headerNewlines: number;
}

export type DrillDownCoverage = { kind: "file"; path: string } | { kind: "text" };

export interface DrillDownResult {
  text: string;
  /** Absent when `text` is not a body rendering (lists, "not found" notices). */
  paging?: DrillDownPaging;
  /** Which content body was rendered, when `text` is an actual body. */
  coverage?: DrillDownCoverage;
}

interface ContentBearingCall {
  id?: string;
  name: string;
  path: string;
  content?: string;
  oldText?: string;
  newText?: string;
  edits?: Array<{ oldText?: string; newText?: string }>;
}

interface PathCall {
  id?: string;
  name: string;
  path: string;
}

interface CommandCall {
  id?: string;
  name: string;
  command: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Find content-bearing tool calls that have a `path` argument and at least
 * one content field (content, edits, oldText, newText).
 * Uses the shared isContentBearing() heuristic from content.ts.
 */
function findContentBearingCalls(content: unknown[]): ContentBearingCall[] {
  if (!Array.isArray(content)) return [];
  const results: ContentBearingCall[] = [];
  for (const part of content) {
    if (!part || (part as any).type !== "toolCall") continue;
    const args = (part as any).arguments ?? {};
    if (!isContentBearing(args)) continue;
    const path = extractPath(args);
    if (!path) continue;
    const entry: ContentBearingCall = { name: (part as any).name ?? "", path };
    if (typeof (part as any).id === "string") entry.id = (part as any).id;
    if (typeof args.content === "string") entry.content = args.content;
    if (Array.isArray(args.edits)) {
      entry.edits = args.edits.filter(
        (e: unknown): e is { oldText?: string; newText?: string } =>
          e !== null && typeof e === "object",
      );
    }
    if (typeof args.oldText === "string" && !Array.isArray(args.edits))
      entry.oldText = args.oldText;
    if (typeof args.newText === "string" && !Array.isArray(args.edits))
      entry.newText = args.newText;
    results.push(entry);
  }
  return results;
}

/** Any tool call that names a file, including read/grep/bash-style calls. */
function findPathCalls(content: unknown[]): PathCall[] {
  if (!Array.isArray(content)) return [];
  const results: PathCall[] = [];
  for (const part of content) {
    if (!part || (part as any).type !== "toolCall") continue;
    const args = (part as any).arguments ?? {};
    const path = extractPath(args);
    if (!path) continue;
    const call: PathCall = { name: (part as any).name ?? "", path };
    if (typeof (part as any).id === "string") call.id = (part as any).id;
    results.push(call);
  }
  return results;
}

/** Bash-style calls carry a command instead of a path. */
function findCommandCalls(content: unknown[]): CommandCall[] {
  if (!Array.isArray(content)) return [];
  const results: CommandCall[] = [];
  for (const part of content) {
    if (!part || (part as any).type !== "toolCall") continue;
    const args = (part as any).arguments ?? {};
    if (typeof args.command !== "string" || !args.command.trim()) continue;
    const call: CommandCall = {
      name: (part as any).name ?? "",
      command: args.command,
    };
    if (typeof (part as any).id === "string") call.id = (part as any).id;
    results.push(call);
  }
  return results;
}

const countLabel = (count: number, singular: string, pluralForm: string): string =>
  `${count} ${count === 1 ? singular : pluralForm}`;

const isReadCall = (call: { name: string }): boolean => call.name.toLowerCase() === "read";
const isBashCall = (call: { name: string }): boolean => {
  const name = call.name.toLowerCase();
  return name === "bash" || name === "shell";
};

function pathMatches(path: string, pattern: string): boolean {
  const normalizedPath = path.replace(/\\/g, "/");
  const normalizedPattern = pattern.replace(/\\/g, "/");
  return normalizedPath.includes(normalizedPattern);
}

interface ToolResultMatch {
  index: number;
  message: Message;
}

/** The tool result that follows a tool call, matched by toolCallId when present. */
function findToolResult(
  rawMessages: Message[],
  callIndex: number,
  toolCallId: string | undefined,
  allowedIndices?: ReadonlySet<number>,
): ToolResultMatch | undefined {
  for (let index = callIndex + 1; index < rawMessages.length; index++) {
    if (allowedIndices && !allowedIndices.has(index)) continue;
    const message = rawMessages[index] as Record<string, unknown>;
    if (message?.role !== "toolResult") continue;
    if (!toolCallId || message.toolCallId === toolCallId)
      return { index, message: message as Message };
  }
  return undefined;
}

/** The assistant tool call that produced a tool result, matched by toolCallId. */
function findToolCallForResult(
  rawMessages: Message[],
  resultIndex: number,
  toolCallId: string | undefined,
  allowedIndices?: ReadonlySet<number>,
): { index: number; arguments: Record<string, unknown> } | undefined {
  for (let index = resultIndex - 1; index >= 0; index--) {
    if (allowedIndices && !allowedIndices.has(index)) continue;
    const message = rawMessages[index] as Record<string, unknown>;
    if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
    for (const part of message.content as Array<Record<string, unknown>>) {
      if (part?.type !== "toolCall") continue;
      if (toolCallId && part.id !== toolCallId) continue;
      return { index, arguments: (part.arguments ?? {}) as Record<string, unknown> };
    }
  }
  return undefined;
}

function readResultPath(
  rawMessages: Message[],
  resultIndex: number,
  message: Record<string, unknown>,
  allowedIndices?: ReadonlySet<number>,
): string | undefined {
  const call = findToolCallForResult(
    rawMessages,
    resultIndex,
    message.toolCallId as string | undefined,
    allowedIndices,
  );
  return call ? (extractPath(call.arguments) ?? undefined) : undefined;
}

function readCallNote(
  entryIndex: number,
  readCalls: PathCall[],
  rawMessages: Message[],
  allowedIndices?: ReadonlySet<number>,
): string {
  if (readCalls.length === 0) return "";
  const lines = readCalls.map((call) => {
    const result = findToolResult(rawMessages, entryIndex, call.id, allowedIndices);
    return `  read(${call.path})${result ? ` → #${result.index}:text` : " (result not on active lineage)"}`;
  });
  return `\n\nEntry #${entryIndex} has no write/edit content; it reads:\n${lines.join("\n")}\nRead calls do not store drillable content; use the read result's :text drill-down.`;
}

function bashCallNote(
  entryIndex: number,
  call: CommandCall,
  rawMessages: Message[],
  allowedIndices?: ReadonlySet<number>,
): string {
  const result = findToolResult(rawMessages, entryIndex, call.id, allowedIndices);
  const resultHint = result
    ? `its output is in #${result.index}:text`
    : "its result is not on the active lineage";
  return `\n\nEntry #${entryIndex} is a bash command; ${resultHint}. Use #${entryIndex}:text for the command${result ? `, or #${result.index}:text for the output` : ""}.`;
}

function bashResultNote(
  entryIndex: number,
  message: Record<string, unknown>,
  rawMessages: Message[],
  allowedIndices?: ReadonlySet<number>,
): string {
  const call = findToolCallForResult(
    rawMessages,
    entryIndex,
    message.toolCallId as string | undefined,
    allowedIndices,
  );
  const command = call ? (call.arguments.command as string | undefined) : undefined;
  const prefix = command ? `Command: $ ${command}\n\n` : "";
  return `\n\n${prefix}Entry #${entryIndex} is a bash result; use #${entryIndex}:text for the command and output.`;
}

function readResultNote(
  entryIndex: number,
  message: Record<string, unknown>,
  rawMessages: Message[],
  allowedIndices?: ReadonlySet<number>,
): string {
  const path = readResultPath(rawMessages, entryIndex, message, allowedIndices);
  return `\n\nEntry #${entryIndex} is a read result${path ? ` for ${path}` : ""}; use #${entryIndex}:text to read the output.`;
}

/** Name the non-content file operations when a drill-down has no body to show. */
function missingContentNote(
  entryIndex: number,
  pathCalls: PathCall[],
  contentCalls: ContentBearingCall[],
  rawMessages: Message[],
  allowedIndices?: ReadonlySet<number>,
): string {
  if (pathCalls.length === 0) return "";
  const contentPaths = new Set(contentCalls.map((call) => call.path));
  const nonContent = pathCalls.filter((call) => !contentPaths.has(call.path));
  if (nonContent.length === 0) return "";
  const readCalls = nonContent.filter(isReadCall);
  if (readCalls.length === nonContent.length) {
    return readCallNote(entryIndex, readCalls, rawMessages, allowedIndices);
  }
  const items = nonContent.map((call) => `  ${call.name}(${call.path})`);
  return `\n\nEntry #${entryIndex} has no write/edit content; it references:\n${items.join("\n")}\nOnly write/edit tool calls store drillable content; use #${entryIndex}:text for the message body.`;
}

/** Format content for display with optional offset/limit slicing.
 *
 * When full=true, shows everything ignoring offset/limit.
 * When offset/limit given, shows a window with "Lines X-Y (of Z)" header.
 * When neither, shows preview (first 30 lines) with truncation hint.
 */
function formatToolCallContent(
  tc: ContentBearingCall,
  entryIndex: number,
  options?: { full?: boolean; offset?: number; limit?: number },
): DrillDownResult {
  let body: string;
  if (tc.content) {
    body = tc.content;
  } else if (tc.edits) {
    body = tc.edits
      .map(
        (e, i) => `--- edit ${i + 1} ---\n${e.oldText ?? ""}\n--- becomes ---\n${e.newText ?? ""}`,
      )
      .join("\n\n");
  } else if (tc.oldText && tc.newText) {
    body = `--- old ---\n${tc.oldText}\n--- new ---\n${tc.newText}`;
  } else {
    body = "(no file content found in tool call arguments)";
  }

  const full = options?.full ?? false;
  const offset = options?.offset;
  const limit = options?.limit;
  const allLines = body.split("\n");
  const totalLines = allLines.length;
  const bodySize = `${countLabel(totalLines, "line", "lines")}, ${countLabel(body.length, "char", "chars")}`;
  const previewLimit = DRILLDOWN_PAGE_LINES;
  const MAX_FULL_BYTES = 50 * 1024;

  if (full) {
    // Full content: capped at 50KB
    if (Buffer.byteLength(body, "utf8") > MAX_FULL_BYTES) {
      const truncated = body.slice(0, MAX_FULL_BYTES);
      return {
        text: `File: ${tc.path}
Tool: ${tc.name} (${bodySize})

${truncated}

... (${Buffer.byteLength(body, "utf8") - MAX_FULL_BYTES} more bytes — file exceeds 50KB display limit. Use #${entryIndex}:${tc.path}:${previewLimit} for next page.)`,
        paging: {
          startLine: 0,
          shownLines: truncated.split("\n").length - 1,
          totalLines,
          headerNewlines: 3,
        },
        coverage: { kind: "file", path: tc.path },
      };
    }
    return {
      text: `File: ${tc.path}
Tool: ${tc.name} (${bodySize})

${body}`,
      paging: { startLine: 0, shownLines: totalLines, totalLines, headerNewlines: 3 },
      coverage: { kind: "file", path: tc.path },
    };
  }

  if (offset !== undefined) {
    // Offset-based window: show slice
    const startLine = Math.max(0, offset);
    const maxLines = limit ?? DRILLDOWN_PAGE_LINES;
    const endLine = Math.min(startLine + maxLines, totalLines);
    const visible = allLines.slice(startLine, endLine);
    const displayStart = startLine + 1; // 1-indexed for user display

    if (visible.length === 0) {
      return {
        text: `Offset ${startLine} is beyond file length ${totalLines}. Use #${entryIndex}:${tc.path} for the first ${previewLimit} lines.`,
      };
    }

    let result = `File: ${tc.path}
Tool: ${tc.name} (${bodySize})
Lines ${displayStart}-${endLine} (of ${totalLines}):

`;
    result += visible.join("\n");

    if (endLine < totalLines) {
      result += `\n\n--- Use #${entryIndex}:${tc.path}:${endLine} or #${entryIndex}:${tc.path}:${endLine}:${maxLines} for next ${maxLines} lines, #${entryIndex}:${tc.path}:full for complete ---`;
    } else if (offset > 0) {
      result += `\n\n(End of file)`;
    }

    return {
      text: result,
      paging: {
        startLine,
        shownLines: visible.length,
        totalLines,
        headerNewlines: 4,
      },
      coverage: { kind: "file", path: tc.path },
    };
  }

  // Default preview mode: first ${previewLimit} lines
  if (totalLines > previewLimit) {
    const preview = allLines.slice(0, previewLimit).join("\n");
    return {
      text: `File: ${tc.path}
Tool: ${tc.name} (${bodySize})

${preview}

...(${totalLines - previewLimit} more lines — use #${entryIndex}:${tc.path}:full for complete content, or #${entryIndex}:${tc.path}:${previewLimit} for next ${previewLimit} lines)`,
      paging: { startLine: 0, shownLines: previewLimit, totalLines, headerNewlines: 3 },
      coverage: { kind: "file", path: tc.path },
    };
  }

  return {
    text: `File: ${tc.path}
Tool: ${tc.name} (${bodySize})

${body}`,
    paging: { startLine: 0, shownLines: totalLines, totalLines, headerNewlines: 3 },
    coverage: { kind: "file", path: tc.path },
  };
}

/**
 * Raw message body text for #N:text drill-down: user/assistant/toolResult
 * text plus bashExecution command+output. Empty when the entry carries no
 * text of its own (e.g. a bare toolCall with no text parts).
 */
function messageBodyText(msg: Record<string, unknown>): string {
  // bashExecution carries command+output instead of content.
  if (msg.role === "bashExecution") {
    return `$ ${String(msg.command ?? "")}\n${String(msg.output ?? "")}`;
  }
  return recallTextOf(msg.content as never);
}

// ── Message-text drill-down (#N:text) ─────────────────────────────────────

/**
 * Format a message body (not tool-call file content) for #N:text drill-down,
 * with the same preview / window / full semantics as formatToolCallContent.
 *
 * Covers user/assistant/toolResult text plus bashExecution command+output,
 * so an expanded entry that was clipped by the response budget can still be
 * read completely via #N:text:offset:limit / #N:text:full.
 */
function formatMessageText(
  msg: Record<string, unknown>,
  entryIndex: number,
  options?: { full?: boolean; offset?: number; limit?: number },
  context?: { prefix?: string; fallback?: string },
): DrillDownResult {
  const rawBody = messageBodyText(msg);
  const body = rawBody.trim()
    ? `${context?.prefix ?? ""}${rawBody}`
    : (context?.fallback ?? rawBody);
  const trimmed = body.trim();
  if (!trimmed) {
    return { text: `Entry #${entryIndex} is empty (no message text).` };
  }

  const full = options?.full ?? false;
  const offset = options?.offset;
  const limit = options?.limit;
  const allLines = body.split("\n");
  const totalLines = allLines.length;
  const bodySize = `${countLabel(totalLines, "line", "lines")}, ${countLabel(body.length, "char", "chars")}`;
  const previewLimit = DRILLDOWN_PAGE_LINES;
  const MAX_FULL_BYTES = 50 * 1024;

  if (full) {
    if (Buffer.byteLength(body, "utf8") > MAX_FULL_BYTES) {
      const truncated = body.slice(0, MAX_FULL_BYTES);
      return {
        text: `Entry #${entryIndex} message text (${bodySize}):\n\n${truncated}\n\n... (${Buffer.byteLength(body, "utf8") - MAX_FULL_BYTES} more bytes — entry exceeds 50KB display limit. Use #${entryIndex}:text:${previewLimit} for next page.)`,
        paging: {
          startLine: 0,
          shownLines: truncated.split("\n").length - 1,
          totalLines,
          headerNewlines: 2,
        },
        coverage: { kind: "text" },
      };
    }
    return {
      text: `Entry #${entryIndex} message text (${bodySize}):\n\n${body}`,
      paging: { startLine: 0, shownLines: totalLines, totalLines, headerNewlines: 2 },
      coverage: { kind: "text" },
    };
  }

  if (offset !== undefined) {
    const startLine = Math.max(0, offset);
    const maxLines = limit ?? DRILLDOWN_PAGE_LINES;
    const endLine = Math.min(startLine + maxLines, totalLines);
    const visible = allLines.slice(startLine, endLine);
    const displayStart = startLine + 1;

    if (visible.length === 0) {
      return {
        text: `Offset ${startLine} is beyond message length ${totalLines}. Use #${entryIndex}:text for the first ${previewLimit} lines.`,
      };
    }

    let result = `Entry #${entryIndex} message text — lines ${displayStart}-${endLine} (of ${totalLines}; ${countLabel(body.length, "char", "chars")}):\n\n`;
    result += visible.join("\n");

    if (endLine < totalLines) {
      result += `\n\n--- Use #${entryIndex}:text:${endLine} or #${entryIndex}:text:${endLine}:${maxLines} for next ${maxLines} lines, #${entryIndex}:text:full for complete ---`;
    } else if (offset > 0) {
      result += `\n\n(End of message)`;
    }
    return {
      text: result,
      paging: { startLine, shownLines: visible.length, totalLines, headerNewlines: 2 },
      coverage: { kind: "text" },
    };
  }

  if (totalLines > previewLimit) {
    const preview = allLines.slice(0, previewLimit).join("\n");
    return {
      text: `Entry #${entryIndex} message text (${bodySize}):\n\n${preview}\n\n...(${totalLines - previewLimit} more lines — use #${entryIndex}:text:full for complete content, or #${entryIndex}:text:${previewLimit} for next ${previewLimit} lines)`,
      paging: { startLine: 0, shownLines: previewLimit, totalLines, headerNewlines: 2 },
      coverage: { kind: "text" },
    };
  }

  return {
    text: `Entry #${entryIndex} message text (${bodySize}):\n\n${body}`,
    paging: { startLine: 0, shownLines: totalLines, totalLines, headerNewlines: 2 },
    coverage: { kind: "text" },
  };
}

// ── Parse drill-down query ────────────────────────────────────────────────

/**
 * Pattern: #N:path, #N:path:full, #N:path:offset, or #N:path:offset:limit
 * Group 1: index number
 * Group 2: path (consumed lazily, expanded until suffix can match)
 * Group 3: suffix — "full", a number (offset), or "offset:limit"
 */
const DRILLDOWN_PATTERN = /^#(\d+):(.+?)(?::(full|\d+(?::\d+)?))?$/;

/**
 * Parse a drill-down query like #42:auth.ts or #42:auth.ts:full.
 * Returns null if the query doesn't match the drill-down pattern.
 *
 * Suffixes:
 *   :full       → full content (no truncation)
 *   :30         → offset 30 lines, default limit (30)
 *   :30:20      → offset 30 lines, limit 20 lines
 *   (none)      → preview first 30 lines
 */
export function parseDrillDown(query: string): {
  index: number;
  pathPattern: string;
  full: boolean;
  offset?: number;
  limit?: number;
} | null {
  const match = query.match(DRILLDOWN_PATTERN);
  if (!match) return null;
  const index = parseInt(match[1], 10);
  const pathPattern = match[2];
  const suffix = match[3];

  if (suffix === "full") {
    return {
      index,
      pathPattern,
      full: true,
      offset: undefined,
      limit: undefined,
    };
  }

  if (suffix !== undefined) {
    // Parse "offset" or "offset:limit"
    const parts = suffix.split(":");
    const offset = parseInt(parts[0], 10);
    const limit = parts[1] !== undefined ? parseInt(parts[1], 10) : undefined;
    if (!Number.isNaN(offset)) {
      return { index, pathPattern, full: false, offset, limit };
    }
  }

  return {
    index,
    pathPattern,
    full: false,
    offset: undefined,
    limit: undefined,
  };
}

// ── Main export ───────────────────────────────────────────────────────────

/**
 * Expand a drill-down query (#N:path) to tool call content.
 *
 * Offset/limit let you page through file content incrementally (like pi's read tool):
 *   #42:auth.ts         → first 30 lines (preview)
 *   #42:auth.ts:full    → all content
 *   #42:auth.ts:30      → lines 31-60 (default limit 30)
 *   #42:auth.ts:30:20   → lines 31-50 (custom limit 20)
 *
 * @param sessionFile - Path to the JSONL session file
 * @param entryIndex - The message index (#N)
 * @param pathPattern - File path substring to match, or the "file" / "text"
 *   keywords ("text" renders the entry's own message body)
 * @param full - If true, return complete content without truncation
 * @param offset - Line offset (0-indexed) for windowed content
 * @param limit - Max lines to show (default 30 for windowed, ignored if full=true)
 * @returns Formatted content string
 */
export function expandEntryFile(
  sessionFile: string,
  entryIndex: number,
  pathPattern: string,
  full = false,
  offset?: number,
  limit?: number,
  allowedIndices?: ReadonlySet<number>,
): string {
  return expandEntryFileDetailed(
    sessionFile,
    entryIndex,
    pathPattern,
    full,
    offset,
    limit,
    allowedIndices,
  ).text;
}

/**
 * Same expansion as {@link expandEntryFile}, plus the paging coordinates of the
 * rendered body. Callers that cap the response (recall budget) use them to point
 * a continuation at the line the cap stopped inside of.
 */
export function expandEntryFileDetailed(
  sessionFile: string,
  entryIndex: number,
  pathPattern: string,
  full = false,
  offset?: number,
  limit?: number,
  allowedIndices?: ReadonlySet<number>,
): DrillDownResult {
  const { rawMessages } = loadAllMessages(sessionFile, true);

  if (entryIndex < 0 || entryIndex >= rawMessages.length) {
    return { text: `Entry #${entryIndex} not found in session history.` };
  }
  if (allowedIndices && !allowedIndices.has(entryIndex)) {
    return { text: `Entry #${entryIndex} is not on the active lineage.` };
  }

  const msg = rawMessages[entryIndex];
  const msgRecord = msg as unknown as Record<string, unknown>;
  const content = msg.content as unknown[];
  const calls = findContentBearingCalls(content);
  const pathCalls = findPathCalls(content);
  const commandCalls = findCommandCalls(content);
  const readCalls = pathCalls.filter(isReadCall);
  const matched = calls.filter((tc) => pathMatches(tc.path, pathPattern));
  const hasMessageText = messageBodyText(msgRecord).trim().length > 0;
  const role = typeof msgRecord.role === "string" ? msgRecord.role : "";
  const toolName = typeof msgRecord.toolName === "string" ? msgRecord.toolName : "";
  const isReadResult = role === "toolResult" && toolName.toLowerCase() === "read";
  const isBashResult =
    role === "toolResult" &&
    (toolName.toLowerCase() === "bash" || toolName.toLowerCase() === "shell");
  const bashCall = commandCalls.find(isBashCall);
  const bashResultCommand = isBashResult
    ? (findToolCallForResult(
        rawMessages,
        entryIndex,
        msgRecord.toolCallId as string | undefined,
        allowedIndices,
      )?.arguments.command as string | undefined)
    : undefined;
  const textContext =
    isBashResult && bashResultCommand
      ? { prefix: `$ ${bashResultCommand}\n` }
      : !hasMessageText && bashCall
        ? { fallback: `$ ${bashCall.command}` }
        : undefined;

  // Special case: #42:text — message body text. Mirrors #42:file but renders
  // the entry's own text (user/assistant/toolResult/bash), letting a
  // budget-clipped expanded entry be paged in full.
  // "text" is also a substring of real file paths (context.txt, ...), so when
  // the entry has message text it wins and matching file ops are named in a
  // note (still reachable via a more-specific path or #N:file); when it has no
  // message text, legacy file-substring matching applies unchanged.
  if (pathPattern === "text") {
    if (hasMessageText || textContext?.fallback) {
      const rendered = formatMessageText(
        msgRecord,
        entryIndex,
        { full, offset, limit },
        textContext,
      );
      if (matched.length > 0) {
        rendered.text += `\n\n--- Note: entry #${entryIndex} also has ${matched.length} file operation(s) matching "text" — use #${entryIndex}:<more-specific-path> or #${entryIndex}:file for file content ---`;
      }
      return rendered;
    }
    if (matched.length === 0) {
      if (readCalls.length > 0)
        return {
          text: readCallNote(entryIndex, readCalls, rawMessages, allowedIndices).trim(),
        };
      if (isReadResult)
        return {
          text: readResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim(),
        };
      if (bashCall)
        return { text: bashCallNote(entryIndex, bashCall, rawMessages, allowedIndices).trim() };
      if (isBashResult)
        return {
          text: bashResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim(),
        };
      const rendered = formatMessageText(msgRecord, entryIndex, { full, offset, limit });
      const note = missingContentNote(entryIndex, pathCalls, calls, rawMessages, allowedIndices);
      return note ? { ...rendered, text: `${rendered.text}${note}` } : rendered;
    }
    // No message text but files match "text": fall through to file matching.
  }

  // Special case: #42:file keyword
  if (pathPattern === "file") {
    if (calls.length === 0) {
      if (readCalls.length > 0)
        return {
          text: readCallNote(entryIndex, readCalls, rawMessages, allowedIndices).trim(),
        };
      if (isReadResult)
        return {
          text: readResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim(),
        };
      if (bashCall)
        return { text: bashCallNote(entryIndex, bashCall, rawMessages, allowedIndices).trim() };
      if (isBashResult)
        return {
          text: bashResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim(),
        };
      if (role === "bashExecution") {
        return {
          text: `Entry #${entryIndex} is a bash command; use #${entryIndex}:text to read its command and output.`,
        };
      }
      if (hasMessageText) {
        return {
          text: `No file content found in entry #${entryIndex}; use #${entryIndex}:text for the message body.`,
        };
      }
      return { text: `Entry #${entryIndex} is empty; nothing to drill.` };
    }
    if (calls.length === 1) {
      const rendered = formatToolCallContent(calls[0], entryIndex, { full, offset, limit });
      const prefix = `Entry #${entryIndex} has 1 file operation: ${calls[0].path}\n\n`;
      return {
        ...rendered,
        text: `${prefix}${rendered.text}`,
        paging: rendered.paging
          ? { ...rendered.paging, headerNewlines: rendered.paging.headerNewlines + 2 }
          : undefined,
      };
    }
    // Multiple content-bearing calls — list them
    const items = calls.map((tc) => `  [#${entryIndex}:${tc.path}] ${tc.name}(${tc.path})`);
    return {
      text: `Entry #${entryIndex} has ${calls.length} file operations:\n${items.join("\n")}\n\nUse #${entryIndex}:<path> (one of the paths above) to drill into a specific file.`,
    };
  }

  if (matched.length === 0) {
    if (readCalls.length > 0)
      return {
        text: readCallNote(entryIndex, readCalls, rawMessages, allowedIndices).trim(),
      };
    if (isReadResult) {
      const path = readResultPath(rawMessages, entryIndex, msgRecord, allowedIndices);
      if (!path || pathMatches(path, pathPattern)) {
        return {
          text: readResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim(),
        };
      }
    }
    if (bashCall)
      return { text: bashCallNote(entryIndex, bashCall, rawMessages, allowedIndices).trim() };
    if (isBashResult)
      return { text: bashResultNote(entryIndex, msgRecord, rawMessages, allowedIndices).trim() };
    if (hasMessageText) {
      return {
        text: `No file content found in entry #${entryIndex} for "${pathPattern}"; use #${entryIndex}:text for the message body.`,
      };
    }
    return { text: `Entry #${entryIndex} is empty; nothing to drill.` };
  }

  if (matched.length > 1) {
    // Ambiguous match — list options instead of silently picking the first
    const items = matched.map((tc) => `  [#${entryIndex}:${tc.path}] ${tc.name}(${tc.path})`);
    return {
      text: `Entry #${entryIndex} has ${matched.length} file operations matching "${pathPattern}":
${items.join("\n")}

Use #${entryIndex}:<more-specific-path> to drill into a specific file.`,
    };
  }

  return formatToolCallContent(matched[0], entryIndex, { full, offset, limit });
}
