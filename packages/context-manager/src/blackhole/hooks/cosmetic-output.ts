// Forked from pi-blackhole v0.5.20 src/hooks/cosmetic-output.ts (MIT, © 2026 k0valik).
/**
 * Cosmetic pre-compaction output — display-only copy of the newest assistant
 * text that a successful Blackhole compaction removed from view.
 *
 * Design constraints (see vault plan 202609142207-plan-cosmetic-compaction-output.md):
 *  - Display only. A plain Pi `custom` entry is rendered by the host but never
 *    projected into provider context (`sessionEntryToContextMessages` returns
 *    nothing for it) and never treated as a memory source by Blackhole's own
 *    scanners, which require message/custom_message/branch_summary.
 *  - No cut-policy change: `firstKeptEntryId`, summary text and model retention
 *    are untouched. The copy only fills screen space the rebuild dropped.
 *  - Bounded: a fixed cap keeps the added disk/redraw cost per compaction small.
 */

import {
  type ExtensionAPI,
  type ExtensionContext,
  getMarkdownTheme,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, stripTerminalSequences, Text } from "@earendil-works/pi-tui";
import { debugLog } from "../om/debug-log.js";
import type { Runtime } from "../om/runtime.js";
import { isBoundaryCompaction, onBoundaryCompactions } from "./boundary-compactions.js";

/** Plain custom-entry type. Never a `custom_message` — those enter context. */
export const PRE_COMPACTION_OUTPUT_TYPE = "blackhole-pre-compaction-output";

/** Copied-text cap in UTF-8 bytes. Fixed by design; not a user setting. */
export const PRE_COMPACTION_MAX_BYTES = 16 * 1024;

/** Bound on the backwards walk over summarized entries. */
const MAX_SCAN_ENTRIES = 600;

export interface PreCompactionOutputData {
  /** Copied assistant text (possibly truncated). */
  text: string;
  /** Session entry the text came from. */
  sourceEntryId: string;
  /** Compaction entry this copy belongs to (idempotency key). */
  compactionEntryId: string;
  /** True when the original text exceeded the byte cap. */
  truncated: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Object-only guard for values already typed as a union.
 *
 * `isRecord` over-narrows a message union: on Pi 0.87 only one member is
 * assignable to `Record<string, unknown>`, so `message.role` collapsed to that
 * member and the `assistant` comparison became a type error. This guard keeps
 * the runtime null check without narrowing the union away.
 */
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Fail-closed validator for persisted data (hand-edited or older sessions). */
export function isPreCompactionOutputData(value: unknown): value is PreCompactionOutputData {
  if (!isRecord(value)) return false;
  return (
    typeof value.text === "string" &&
    value.text.trim().length > 0 &&
    typeof value.sourceEntryId === "string" &&
    value.sourceEntryId.length > 0 &&
    typeof value.compactionEntryId === "string" &&
    value.compactionEntryId.length > 0 &&
    typeof value.truncated === "boolean"
  );
}

/** Plain text of an assistant message: text blocks only, no thinking, no tools. */
export function assistantText(message: unknown): string | undefined {
  if (!isRecord(message)) return undefined;
  const content = message.content;
  if (typeof content === "string") {
    return content.trim().length > 0 ? content : undefined;
  }
  if (!Array.isArray(content)) return undefined;
  const parts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
      if (block.text.trim().length > 0) parts.push(block.text);
    }
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

/** Truncate to a UTF-8 byte budget without splitting a code point. */
export function truncateToBytes(
  text: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return { text, truncated: false };
  let bytes = 0;
  let out = "";
  for (const char of text) {
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > maxBytes) break;
    bytes += size;
    out += char;
  }
  return { text: out, truncated: true };
}

/**
 * Newest assistant text omitted by this compaction.
 *
 * Walks the session path backwards from the compaction entry to find the
 * latest eligible assistant text. If it survives into context, do not copy an
 * older answer after it; otherwise return it as the display-copy candidate.
 */
export function selectOmittedAssistantText(opts: {
  /** Session path, oldest first (host `getBranch()`). */
  branch: readonly SessionEntry[];
  /** Entry ids that remain in provider context (host `buildContextEntries()`). */
  retainedIds: ReadonlySet<string>;
  /** The compaction entry that just succeeded. */
  compactionEntryId: string;
  maxScan?: number;
}): { entryId: string; text: string } | undefined {
  const { branch, retainedIds, compactionEntryId } = opts;
  const maxScan = opts.maxScan ?? MAX_SCAN_ENTRIES;
  const start = branch.findIndex((entry) => entry?.id === compactionEntryId);
  if (start < 0) return undefined;
  const first = Math.max(0, start - maxScan);
  for (let i = start - 1; i >= first; i--) {
    const entry = branch[i];
    if (!entry?.id) continue;
    if (entry.type !== "message") continue;
    const message = entry.message;
    if (!isObject(message) || message.role !== "assistant") continue;
    if (message.stopReason === "aborted") continue;
    const text = assistantText(message);
    if (!text) continue;
    if (retainedIds.has(entry.id)) return undefined;
    return { entryId: entry.id, text };
  }
  return undefined;
}

/** Build the stored payload for one compaction, or undefined when nothing to show. */
export function buildPreCompactionOutputData(opts: {
  branch: readonly SessionEntry[];
  retainedIds: ReadonlySet<string>;
  compactionEntry: { id: string };
}): PreCompactionOutputData | undefined {
  const selected = selectOmittedAssistantText({
    branch: opts.branch,
    retainedIds: opts.retainedIds,
    compactionEntryId: opts.compactionEntry.id,
  });
  if (!selected) return undefined;
  // Copied text is data, never terminal control: drop escape sequences before
  // they are stored (and before the byte cap is applied).
  const bounded = truncateToBytes(stripTerminalSequences(selected.text), PRE_COMPACTION_MAX_BYTES);
  return {
    text: bounded.text,
    sourceEntryId: selected.entryId,
    compactionEntryId: opts.compactionEntry.id,
    truncated: bounded.truncated,
  };
}

/** True when this compaction already has a cosmetic copy on the branch. */
export function hasPreCompactionOutput(
  branch: readonly SessionEntry[],
  compactionEntryId: string,
): boolean {
  return branch.some(
    (entry) =>
      entry.type === "custom" &&
      entry.customType === PRE_COMPACTION_OUTPUT_TYPE &&
      isPreCompactionOutputData(entry.data) &&
      entry.data.compactionEntryId === compactionEntryId,
  );
}

/**
 * Append the display-only copy of the newest dropped assistant text for a persisted blackhole
 * compaction (its 0.5.20 `session_compact` body): only when the latest eligible assistant text
 * was dropped, `showPreCompactionMessage` from the config file, once per compaction.
 */
function copyDroppedOutput(
  pi: ExtensionAPI,
  runtime: Runtime,
  ctx: ExtensionContext,
  compactionEntry: { id?: unknown; details?: unknown } | undefined,
): void {
  try {
    runtime.ensureConfig(ctx.cwd ?? process.cwd());
    const log = (ev: string, data?: Record<string, unknown>) =>
      debugLog(ev, data, runtime.config.debugLog === true);
    if (runtime.config.showPreCompactionMessage !== true) return;
    const details = compactionEntry?.details;
    if (!isRecord(details) || details.compactor !== "blackhole") return;
    if (typeof compactionEntry?.id !== "string") return;
    const entry = { id: compactionEntry.id };

    const branch = ctx.sessionManager.getBranch();
    if (hasPreCompactionOutput(branch, entry.id)) {
      log("pre_compaction_message.skip", { reason: "already_copied" });
      return;
    }
    const retainedIds = new Set<string>(
      ctx.sessionManager.buildContextEntries().map((e) => e.id),
    );
    const data = buildPreCompactionOutputData({ branch, retainedIds, compactionEntry: entry });
    if (!data) {
      log("pre_compaction_message.skip", { reason: "no_omitted_assistant_text" });
      return;
    }
    pi.appendEntry(PRE_COMPACTION_OUTPUT_TYPE, data);
    log("pre_compaction_message.append", {
      sourceEntryId: data.sourceEntryId,
      compactionEntryId: data.compactionEntryId,
      bytes: Buffer.byteLength(data.text, "utf8"),
      truncated: data.truncated,
    });
  } catch (error) {
    // Cosmetic only: never let a display nicety break compaction handling.
    debugLog(
      "pre_compaction_message.failed",
      { error: error instanceof Error ? error.message : String(error) },
      runtime.config?.debugLog === true,
    );
  }
}

export function registerPreCompactionOutput(pi: ExtensionAPI, runtime: Runtime): void {
  // Plain custom entries need the renderer API. Older supported Pi hosts may
  // lack it; without one the copy would be invisible, so register nothing.
  if (typeof pi.registerEntryRenderer !== "function") return;

  pi.registerEntryRenderer<PreCompactionOutputData>(
    PRE_COMPACTION_OUTPUT_TYPE,
    (entry, _options, theme) => {
      if (!isPreCompactionOutputData(entry?.data)) return undefined;
      const data = entry.data;
      const container = new Container();
      container.addChild(new Text(theme.fg("dim", "[Previous output — display only]"), 0, 0));
      // Copied text is data, never terminal control: strip escape sequences
      // before the Markdown component can pass them to the terminal.
      container.addChild(new Markdown(stripTerminalSequences(data.text), 0, 0, getMarkdownTheme()));
      if (data.truncated) {
        container.addChild(new Text(theme.fg("dim", "[Copy truncated]"), 0, 0));
      }
      return container;
    },
  );

  // Compactions pi announces: upstream's `session_compact` handler. A boundary compaction
  // (marker in `details`) has none; its copy is the deferred consumer below (design B5).
  pi.on("session_compact", (event, ctx) => {
    if (event?.fromExtension !== true) return;
    if (isBoundaryCompaction(event.compactionEntry)) return;
    copyDroppedOutput(pi, runtime, ctx, event.compactionEntry);
  });

  onBoundaryCompactions(pi, "pre-compaction-output", (entry, ctx) => {
    copyDroppedOutput(pi, runtime, ctx, entry);
  });
}
