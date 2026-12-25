// Forked from pi-blackhole v0.6.0 src/core/content.ts (MIT, © 2026 k0valik).
import type { Message } from "@earendil-works/pi-ai";
import { hasCJK } from "./segment.js";
import { PATH_KEYS } from "./tool-args.js";

// CJK pause punctuation — clauses end with these and are NOT followed by
// whitespace (#106). Used by clip's fallback for space-free text. (Sentence-
// level terminators 。！？； are handled by clipSentence directly; this set
// adds the pause level ，、：.)
const CJK_PAUSE_GLOBAL_RE = /[。！？；，、：]/gu;

export const clip = (text: string, max = 200): string => {
  if (text.length <= max) return text;
  // Try to cut at a word boundary
  const cut = text.lastIndexOf(" ", max);
  let end = cut > max * 0.6 ? cut : max;
  // No usable space boundary (CJK text is space-free): fall back to the last
  // CJK pause punctuation in the window instead of a hard character cut
  if (end === max && hasCJK(text)) {
    CJK_PAUSE_GLOBAL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let pauseIdx = -1;
    while ((m = CJK_PAUSE_GLOBAL_RE.exec(text)) !== null && m.index < max) {
      if (m.index >= max * 0.6) pauseIdx = m.index;
    }
    if (pauseIdx >= 0) end = pauseIdx + 1;
  }
  // Avoid splitting a surrogate pair
  if (end > 0 && end < text.length) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end--;
  }
  return text.slice(0, end);
};

/**
 * Clip text to last sentence boundary at or before `max` chars.
 * Falls back to word boundary (clip()) if no sentence end is found in the
 * acceptable range. Trailing whitespace stripped.
 */
export const clipSentence = (text: string, max = 200): string => {
  if (text.length <= max) return text;
  // Sentence boundaries: ASCII terminators require whitespace/EOS after (so
  // "3.14" and "file.ts" never cut); CJK terminators (。！？；) are boundaries
  // wherever they appear — they never occur inside words/decimals/URLs, and
  // CJK text follows them without whitespace (#106). Unconditional matching
  // also covers mixed-script followers (。Hello, 。𠮷) a follower-class
  // lookahead would miss. Within [max*0.5, max].
  const window = text.slice(0, max);
  const matches = [...window.matchAll(/[.!?](?:\s|$)|[。！？；]/g)];
  if (matches.length > 0) {
    const last = matches[matches.length - 1];
    const end = (last.index ?? 0) + 1; // include the punctuation
    if (end >= max * 0.5) return text.slice(0, end);
  }
  return clip(text, max);
};

export const nonEmptyLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export const firstLine = (text: string, max = 200): string => clip(text.split("\n")[0] ?? "", max);

export const textParts = (content: Message["content"]): string[] => {
  if (!content) return [];
  if (typeof content === "string") return [content];
  return content.filter((part) => part.type === "text").map((part) => part.text);
};

export const textOf = (content: Message["content"]): string => textParts(content).join("\n");

/** Non-redacted assistant thinking text, in block order. */
export const thinkingOf = (content: Message["content"]): string => {
  if (!content || typeof content === "string") return "";
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    if (part.type !== "thinking" || part.redacted === true) continue;
    if (typeof part.thinking === "string" && part.thinking.length > 0) parts.push(part.thinking);
  }
  return parts.join("\n");
};

/** Recall message body: text blocks plus non-redacted thinking blocks. */
export const recallTextOf = (content: Message["content"]): string => {
  const text = textOf(content);
  const thinking = thinkingOf(content);
  return [text, thinking].filter((part) => part.length > 0).join("\n");
};

/**
 * Check if tool call arguments contain content-bearing data.
 *
 * A call is content-bearing if it has a path argument AND at least one
 * large string/array field (content, edits, oldText, newText).
 * This is a generic heuristic — not dependent on tool names.
 */
export const isContentBearing = (args: Record<string, unknown>): boolean => {
  if (!args || typeof args !== "object") return false;
  // Must have a path in one of the known keys (from tool-args.ts)
  const hasPath = PATH_KEYS.some((k) => typeof args[k] === "string");
  if (!hasPath) return false;
  // Must have at least one content-bearing field
  if (typeof args.content === "string" && args.content.length > 0) return true;
  // edits must be a non-empty array of objects (each with oldText/newText)
  if (
    Array.isArray(args.edits) &&
    args.edits.length > 0 &&
    args.edits.every((e) => typeof e === "object" && e !== null)
  )
    return true;
  // oldText/newText without edits are content-bearing
  if (typeof args.oldText === "string" && args.oldText.length > 0 && args.edits === undefined)
    return true;
  if (typeof args.newText === "string" && args.newText.length > 0 && args.edits === undefined)
    return true;
  return false;
};

/**
 * Extract textual content from tool call arguments (write, edit, hex_edit).
 *
 * Looks for content-bearing tool calls (those with a `path` argument and
 * at least one large string/array field like `content`, `edits`, `oldText`, `newText`).
 * Each call is capped at `maxBytesPerCall` to avoid inflating the search index.
 */
export const toolCallArgsText = (content: Message["content"], maxBytesPerCall = 10_240): string => {
  if (!content || typeof content === "string") return "";
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object" || part.type !== "toolCall") continue;
    const args = part.arguments as Record<string, unknown>;
    if (!isContentBearing(args)) continue;

    let extracted = "";
    if (typeof args.content === "string") {
      extracted += `${args.content.slice(0, maxBytesPerCall)}\n`;
    }
    if (Array.isArray(args.edits)) {
      for (const edit of args.edits) {
        if (extracted.length >= maxBytesPerCall) break;
        if (edit && typeof edit === "object") {
          if (typeof edit.oldText === "string") {
            extracted += `${edit.oldText.slice(0, Math.floor(maxBytesPerCall / 2))}\n`;
          }
          if (extracted.length >= maxBytesPerCall) break;
          if (typeof edit.newText === "string") {
            extracted += `${edit.newText.slice(0, Math.floor(maxBytesPerCall / 2))}\n`;
          }
        }
      }
    }
    if (typeof args.oldText === "string" && !Array.isArray(args.edits)) {
      extracted += `${args.oldText.slice(0, maxBytesPerCall)}\n`;
    }
    if (typeof args.newText === "string" && !Array.isArray(args.edits)) {
      extracted += `${args.newText.slice(0, maxBytesPerCall)}\n`;
    }

    if (extracted) {
      parts.push(extracted.slice(0, maxBytesPerCall));
    }
  }
  return parts.join("\n");
};

/** Extract scalar tool-call arguments for general transcript search. */
export const extractToolCallArgsText = (args: Record<string, unknown>): string => {
  if (!args || typeof args !== "object") return "";
  const parts: string[] = [];
  for (const value of Object.values(args)) {
    if (typeof value === "string") parts.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") parts.push(item);
        else if (item && typeof item === "object") {
          for (const nested of Object.values(item)) {
            if (typeof nested === "string") parts.push(nested);
          }
        }
      }
    }
  }
  return parts.join("\n");
};

/** Extract a snippet of ~`radius` chars around the first match of `term` in `text`. */
export const snippet = (text: string, term: string, radius = 60): string | null => {
  const idx = text.toLowerCase().indexOf(term.toLowerCase());
  if (idx === -1) return null;
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + term.length + radius);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
};
