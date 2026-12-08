// Copied from @earendil-works/pi-coding-agent 1.8.0 dist/core/compaction/compaction.js (MIT).
/**
 * pi's `prepareCompaction` and the helpers it needs that the package root does
 * not export (design B5): `findProjectedCutPoint`, `extractFileOperations`,
 * `estimateProjectedContextTokens`, `getMessagesFromProjectedEntryForCompaction`
 * and their private helpers. The boundary consumer calls it over
 * `ctx.sessionManager.getBranch()` so a boundary draft is built from the same
 * `preparation` pi's own `session_before_compact` would carry.
 *
 * Uses only root-exported symbols (`buildSessionProjection`,
 * `sessionEntryToContextMessages`, `estimateTokens`, `calculateContextTokens`) plus
 * pi-ai's root `getCurrentSystemMessage`. Logic is pi's, typed for TypeScript;
 * `extractFileOpsFromMessage` lives in `file-ops.ts` (copied from `utils.js`).
 * Drift is caught by the preparation-parity contract test (task 4.13); see
 * `../FORK.md` ("pi-vendor") for the diff notes and re-vendoring procedure.
 */
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { getCurrentSystemMessage } from "@earendil-works/pi-ai";
import {
  buildSessionProjection,
  type CompactionSettings,
  calculateContextTokens,
  DEFAULT_COMPACTION_SETTINGS,
  estimateTokens,
  type FileOperations,
  type ProjectedSessionEntry,
  type SessionEntry,
  type SessionProjection,
  sessionEntryToContextMessages,
} from "@earendil-works/pi-coding-agent";
import { createFileOps, extractFileOpsFromMessage } from "./file-ops.js";

/** What pi passes to `session_before_compact` as `event.preparation`. */
export interface CompactionPreparation {
  /** UUID of first entry to keep */
  firstKeptEntryId: string;
  /** Messages that will be summarized and discarded */
  messagesToSummarize: AgentMessage[];
  /** Messages that will be turned into turn prefix summary (if splitting) */
  turnPrefixMessages: AgentMessage[];
  /** Whether this is a split turn (cut point in middle of turn) */
  isSplitTurn: boolean;
  tokensBefore: number;
  /** Summary from previous compaction, for iterative update */
  previousSummary?: string;
  /** File operations extracted from messagesToSummarize */
  fileOps: FileOperations;
  settings: CompactionSettings;
}

type Role = string;
const roleOf = (message: AgentMessage): Role => (message as { role: Role }).role;

/** Extract file operations from messages and previous compaction entries. */
function extractFileOperations(messages: AgentMessage[], entries: SessionEntry[], prevCompactionIndex: number): FileOperations {
  const fileOps = createFileOps();
  // Collect from previous compaction's details (if pi-generated)
  if (prevCompactionIndex >= 0) {
    const prevCompaction = entries[prevCompactionIndex] as { fromHook?: boolean; details?: unknown };
    if (!prevCompaction.fromHook && prevCompaction.details) {
      // fromHook field kept for session file compatibility
      const details = prevCompaction.details as { readFiles?: unknown; modifiedFiles?: unknown };
      if (Array.isArray(details.readFiles)) {
        for (const f of details.readFiles as string[]) fileOps.read.add(f);
      }
      if (Array.isArray(details.modifiedFiles)) {
        for (const f of details.modifiedFiles as string[]) fileOps.edited.add(f);
      }
    }
  }
  // Extract from tool calls in messages
  for (const msg of messages) extractFileOpsFromMessage(msg, fileOps);
  return fileOps;
}

/** Messages a projected entry contributes to a summary: none for compactions, no system messages. */
function getMessagesFromProjectedEntryForCompaction(entry: ProjectedSessionEntry): AgentMessage[] {
  if (entry.sourceEntry.type === "compaction") return [];
  // System messages are prompt state, not conversation; the compaction entry carries their replay.
  return entry.messages.filter((message) => roleOf(message) !== "system");
}

interface UsageLike {
  totalTokens?: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Usage from an assistant message when valid (skips aborted, error and all-zero usage). */
function getAssistantUsage(msg: AgentMessage): UsageLike | undefined {
  if (roleOf(msg) === "assistant" && "usage" in msg) {
    const assistantMsg = msg as { stopReason?: string; usage?: UsageLike };
    if (
      assistantMsg.stopReason !== "aborted" &&
      assistantMsg.stopReason !== "error" &&
      assistantMsg.usage &&
      calculateContextTokens(assistantMsg.usage as never) > 0
    ) {
      return assistantMsg.usage;
    }
  }
  return undefined;
}

function getLastAssistantUsageInfo(messages: AgentMessage[]): { usage: UsageLike; index: number } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const usage = getAssistantUsage(messages[i] as AgentMessage);
    if (usage) return { usage, index: i };
  }
  return undefined;
}

interface ContextTokenEstimate {
  tokens: number;
  usageTokens: number;
  trailingTokens: number;
  lastUsageIndex: number | null;
}

/** Estimate context tokens from messages, using the last assistant usage when available. */
function estimateContextTokens(messages: AgentMessage[]): ContextTokenEstimate {
  const usageInfo = getLastAssistantUsageInfo(messages);
  if (!usageInfo) {
    let estimated = 0;
    for (const message of messages) estimated += estimateTokens(message);
    return { tokens: estimated, usageTokens: 0, trailingTokens: estimated, lastUsageIndex: null };
  }
  const usageTokens = calculateContextTokens(usageInfo.usage as never);
  let trailingTokens = 0;
  for (let i = usageInfo.index + 1; i < messages.length; i++) trailingTokens += estimateTokens(messages[i] as AgentMessage);
  return { tokens: usageTokens + trailingTokens, usageTokens, trailingTokens, lastUsageIndex: usageInfo.index };
}

/** Estimate projected context without trusting usage captured before a later edit or compaction. */
export function estimateProjectedContextTokens(projection: SessionProjection, branchEntries: SessionEntry[]): ContextTokenEstimate {
  const estimate = estimateContextTokens(projection.messages);
  if (estimate.lastUsageIndex !== null) {
    let projectedMessageIndex = 0;
    let usageEntryId: string | undefined;
    for (const entry of projection.entries) {
      const nextMessageIndex = projectedMessageIndex + entry.messages.length;
      if (estimate.lastUsageIndex < nextMessageIndex) {
        usageEntryId = entry.sourceEntry.id;
        break;
      }
      projectedMessageIndex = nextMessageIndex;
    }
    const usageEntryIndex = usageEntryId ? branchEntries.findIndex((entry) => entry.id === usageEntryId) : -1;
    let latestInvalidatingEntryIndex = -1;
    for (let i = branchEntries.length - 1; i >= 0; i--) {
      const entry = branchEntries[i] as SessionEntry;
      if (entry.type === "context_edit" || entry.type === "compaction") {
        latestInvalidatingEntryIndex = i;
        break;
      }
    }
    if (usageEntryIndex > latestInvalidatingEntryIndex) return estimate;
  }
  const currentSystem = getCurrentSystemMessage(projection.messages as never) as AgentMessage | undefined;
  let tokens = currentSystem ? estimateTokens(currentSystem) : 0;
  for (const message of projection.messages) {
    if (roleOf(message) !== "system") tokens += estimateTokens(message);
  }
  return { tokens, usageTokens: 0, trailingTokens: tokens, lastUsageIndex: null };
}

function isCutPointMessage(message: AgentMessage): boolean {
  switch (roleOf(message)) {
    case "user":
    case "assistant":
    case "bashExecution":
    case "custom":
    case "branchSummary":
    case "compactionSummary":
      return true;
    case "toolResult":
      return false;
  }
  return false;
}

function isTurnStartMessage(message: AgentMessage): boolean {
  switch (roleOf(message)) {
    case "user":
    case "bashExecution":
    case "custom":
    case "branchSummary":
    case "compactionSummary":
      return true;
    case "assistant":
    case "toolResult":
      return false;
  }
  return false;
}

function isProjectedTurnStart(entry: ProjectedSessionEntry): boolean {
  if (entry.sourceEntry.type === "compaction") return false;
  return entry.messages.some(isTurnStartMessage);
}

function findProjectedTurnStartIndex(entries: ProjectedSessionEntry[], entryIndex: number, startIndex: number): number {
  for (let i = entryIndex; i >= startIndex; i--) {
    if (isProjectedTurnStart(entries[i] as ProjectedSessionEntry)) return i;
  }
  return -1;
}

interface ProjectedCutPoint {
  firstKeptEntryIndex: number;
  turnStartIndex: number;
  isSplitTurn: boolean;
}

function findProjectedCutPoint(entries: ProjectedSessionEntry[], startIndex: number, endIndex: number, keepRecentTokens: number): ProjectedCutPoint {
  const cutPoints: number[] = [];
  for (let i = startIndex; i < endIndex; i++) {
    const entry = entries[i] as ProjectedSessionEntry;
    if (entry.sourceEntry.type !== "compaction" && entry.messages.some(isCutPointMessage)) cutPoints.push(i);
  }
  if (cutPoints.length === 0) {
    return { firstKeptEntryIndex: startIndex, turnStartIndex: -1, isSplitTurn: false };
  }
  let accumulatedTokens = 0;
  let exceededBudget = false;
  let cutIndex = cutPoints[0] as number;
  for (let i = endIndex - 1; i >= startIndex; i--) {
    const messageTokens = (entries[i] as ProjectedSessionEntry).messages.reduce((sum, message) => sum + estimateTokens(message), 0);
    if (messageTokens === 0) continue;
    accumulatedTokens += messageTokens;
    if (accumulatedTokens >= keepRecentTokens) {
      exceededBudget = true;
      cutIndex = cutPoints.find((candidate) => candidate >= i) ?? (cutPoints[cutPoints.length - 1] as number);
      break;
    }
  }
  // A recovery attempt and its omission edits are context-invisible after the last
  // visible input. Advance only for a closed suffix containing an omitted assistant
  // attempt; arbitrary metadata must not move the cut past unsent input.
  const suffix = entries.slice(cutIndex + 1, endIndex);
  const isIntrinsicallyVisible = (entry: ProjectedSessionEntry): boolean =>
    entry.sourceEntry.type !== "context_edit" && sessionEntryToContextMessages(entry.sourceEntry).length > 0;
  const isOmitted = (entry: ProjectedSessionEntry): boolean => isIntrinsicallyVisible(entry) && entry.messages.length === 0;
  const omittedSuffixIds = new Set(suffix.filter(isOmitted).map((entry) => entry.sourceEntry.id));
  const hasExternalReplacement = suffix.some((entry) => {
    const source = entry.sourceEntry;
    return source.type === "context_edit" && source.replacement !== null && !omittedSuffixIds.has(source.targetId);
  });
  const isRecoveryOmissionSuffix =
    exceededBudget &&
    !hasExternalReplacement &&
    suffix.some((entry) => entry.sourceEntry.type === "message" && roleOf(entry.sourceEntry.message) === "assistant" && isOmitted(entry)) &&
    suffix.every((entry) => entry.sourceEntry.type !== "compaction" && (!isIntrinsicallyVisible(entry) || isOmitted(entry)));
  if (isRecoveryOmissionSuffix) cutIndex++;
  while (cutIndex > startIndex) {
    const previous = entries[cutIndex - 1] as ProjectedSessionEntry;
    if (previous.sourceEntry.type === "compaction" || previous.messages.length > 0) break;
    cutIndex--;
  }
  const startsTurn = isProjectedTurnStart(entries[cutIndex] as ProjectedSessionEntry);
  const turnStartIndex = startsTurn ? -1 : findProjectedTurnStartIndex(entries, cutIndex, startIndex);
  return {
    firstKeptEntryIndex: cutIndex,
    turnStartIndex,
    isSplitTurn: !startsTurn && turnStartIndex !== -1,
  };
}

/**
 * The `preparation` pi's compaction would build for `pathEntries` (`ctx.sessionManager.getBranch()`),
 * or `undefined` when the branch ends with a compaction or nothing can be summarized.
 */
export function prepareCompaction(pathEntries: SessionEntry[], settings: CompactionSettings): CompactionPreparation | undefined {
  if (pathEntries.length > 0 && (pathEntries[pathEntries.length - 1] as SessionEntry).type === "compaction") {
    return undefined;
  }
  const projection = buildSessionProjection(pathEntries);
  const projectedEntries = projection.entries;
  const sourceEntries = projectedEntries.map((entry) => entry.sourceEntry);
  // The newest compaction is projected first. Older compaction entries can still
  // occur in its retained raw range, but their projected contribution is empty.
  const prevCompactionIndex = projectedEntries.findIndex((entry) => entry.sourceEntry.type === "compaction" && entry.messages.length > 0);
  let previousSummary: string | undefined;
  let boundaryStart = 0;
  if (prevCompactionIndex >= 0) {
    const prev = (projectedEntries[prevCompactionIndex] as ProjectedSessionEntry).sourceEntry;
    previousSummary = prev.type === "compaction" ? prev.summary : undefined;
    // The canonical projection has already selected the previous compaction's retained tail.
    boundaryStart = prevCompactionIndex + 1;
  }
  const boundaryEnd = projectedEntries.length;
  const tokensBefore = estimateProjectedContextTokens(projection, pathEntries).tokens;
  const cutPoint = findProjectedCutPoint(projectedEntries, boundaryStart, boundaryEnd, settings.keepRecentTokens ?? DEFAULT_COMPACTION_SETTINGS.keepRecentTokens);
  const firstKeptEntry = projectedEntries[cutPoint.firstKeptEntryIndex]?.sourceEntry;
  if (!firstKeptEntry?.id) return undefined;
  const firstKeptEntryId = firstKeptEntry.id;
  const historyEnd = cutPoint.isSplitTurn ? cutPoint.turnStartIndex : cutPoint.firstKeptEntryIndex;
  const messagesToSummarize = projectedEntries.slice(boundaryStart, historyEnd).flatMap(getMessagesFromProjectedEntryForCompaction);
  const turnPrefixMessages = cutPoint.isSplitTurn
    ? projectedEntries.slice(cutPoint.turnStartIndex, cutPoint.firstKeptEntryIndex).flatMap(getMessagesFromProjectedEntryForCompaction)
    : [];
  if (messagesToSummarize.length === 0 && turnPrefixMessages.length === 0) return undefined;
  // Extract file operations from edited model-visible messages and the previous compaction.
  const fileOps = extractFileOperations(messagesToSummarize, sourceEntries, prevCompactionIndex);
  // Also extract file ops from turn prefix if splitting
  if (cutPoint.isSplitTurn) {
    for (const msg of turnPrefixMessages) extractFileOpsFromMessage(msg, fileOps);
  }
  return {
    firstKeptEntryId,
    messagesToSummarize,
    turnPrefixMessages,
    isSplitTurn: cutPoint.isSplitTurn,
    tokensBefore,
    previousSummary,
    fileOps,
    settings,
  };
}
