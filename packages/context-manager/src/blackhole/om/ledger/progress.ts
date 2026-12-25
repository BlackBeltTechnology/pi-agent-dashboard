// Forked from pi-blackhole v0.6.0 src/om/ledger/progress.ts (MIT, © 2026 k0valik).

import type { PendingOMState } from "../pending.js";
import { estimateEntryTokens, estimateStringTokens, getUsageTokens } from "../tokens.js";
import { foldLedger } from "./fold.js";
import { reflectionToSummaryLine } from "./render-summary.js";
import {
  type Entry,
  isObservationsCoverageData,
  isObservationsRecordedData,
  isObservationsUnanchoredData,
  isReflectionsRecordedData,
  type Observation,
  OM_OBSERVATIONS_COVERAGE,
  OM_OBSERVATIONS_DROPPED,
  OM_OBSERVATIONS_RECORDED,
  OM_OBSERVATIONS_UNANCHORED,
  OM_REFLECTIONS_RECORDED,
  type Reflection,
  supersededIds,
  type V3MemoryCustomType,
} from "./types.js";

/**
 * Observer source entries: the branch conversation the observer projects.
 *
 * `custom_message` is deliberately excluded. Extension injections (recalled
 * memories, rosters, reminders, one-shot results) are aimed at the main session
 * model, not at summarization — observing them re-extracts already-stored
 * content into new observations (a feedback loop for memory extensions) and
 * spends observer tokens on text that is not conversation. The cut lives here,
 * at the source definition, so every consumer (trigger accounting, observer
 * chunk selection, coverage validation, gauges) sees it for free and token
 * estimation runs on the already-cut data.
 *
 * `role: "system"` message entries are also excluded (#222). Pi persists the
 * rendered system prompt as `message` entries (an initial snapshot plus
 * `sections` patches when tools or prompt options change). They are provider
 * context, not conversation: counting the leading prompt made the fresh-session
 * observation gauge start at the system-prompt size, firing the observer on the
 * first exchange. Pi's own context and compaction math skips system messages
 * the same way (`estimateProjectedContextTokens`,
 * `getMessagesFromProjectedEntryForCompaction`).
 *
 * Distinct surfaces that deliberately still include `custom_message`:
 * - recall history rendering (om/ledger/recall.ts SOURCE_TYPES)
 * - the compaction tail anchor in hooks/before-compact.ts (provider-conversation
 *   semantic — still-pending injections stay in the live window)
 */
const SOURCE_ENTRY_TYPES = new Set(["message", "branch_summary"]);

/** Pi stores system prompt snapshots and patches as `message` entries. */
export function isSystemMessageEntry(entry: { type?: string; message?: unknown }): boolean {
  if (entry.type !== "message") return false;
  const message = entry.message;
  return (
    typeof message === "object" &&
    message !== null &&
    "role" in message &&
    message.role === "system"
  );
}

export function isSourceEntry(entry: Entry): boolean {
  return SOURCE_ENTRY_TYPES.has(entry.type) && !isSystemMessageEntry(entry);
}

// Session branches grow by appending at the tip and never rewrite history, so
// the entry index only changes when the set of entry IDs changes. Caching the
// Map here removes a full-branch rebuild from every progress/coverage helper
// on the per-turn trigger path. The cache key uses all entry IDs (not just the
// tip) to avoid collisions when different entry arrays happen to share the same
// tip entry but differ in earlier entries (e.g., across test runs).
let cachedEntryIdsKey: string | undefined;
let cachedEntryIndex: Map<string, number> | undefined;

export function entryIndexById(entries: Entry[]): Map<string, number> {
  const idsKey = entries.map((e) => e.id).join(",");
  if (cachedEntryIndex !== undefined && cachedEntryIdsKey === idsKey) {
    return cachedEntryIndex;
  }
  const idToIndex = new Map<string, number>();
  for (let i = 0; i < entries.length; i++) idToIndex.set(entries[i].id, i);
  cachedEntryIdsKey = idsKey;
  cachedEntryIndex = idToIndex;
  return idToIndex;
}

export function entryIndexForId(entries: Entry[], entryId: string | undefined): number {
  if (!entryId) return -1;
  const idx = entryIndexById(entries).get(entryId);
  return idx ?? -1;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0;
}

function isValidCoverageEntry(
  entry: Entry,
  customType: V3MemoryCustomType,
): entry is Entry & { data: { coversUpToId: string } } {
  if (entry.type !== "custom") return false;
  if (customType === OM_OBSERVATIONS_RECORDED && entry.customType === OM_OBSERVATIONS_COVERAGE)
    return isObservationsCoverageData(entry.data);
  if (entry.customType !== customType) return false;
  if (!isObject(entry.data) || typeof entry.data.coversUpToId !== "string") return false;

  if (customType === OM_OBSERVATIONS_RECORDED) return isNonEmptyArray(entry.data.observations);
  if (customType === OM_REFLECTIONS_RECORDED) return isNonEmptyArray(entry.data.reflections);
  return isNonEmptyArray(entry.data.observationIds);
}

export function latestCoverageIndex(entries: Entry[], customType: V3MemoryCustomType): number {
  const idToIndex = entryIndexById(entries);
  let latest = -1;

  for (const entry of entries) {
    if (!isValidCoverageEntry(entry, customType)) continue;
    const coveredIndex = idToIndex.get(entry.data.coversUpToId);
    if (coveredIndex === undefined) continue;
    if (coveredIndex > latest) latest = coveredIndex;
  }

  return latest;
}

export function latestCoverageMarkerId(
  entries: Entry[],
  customType: V3MemoryCustomType,
): string | undefined {
  const idToIndex = entryIndexById(entries);
  let latestIndex = -1;
  let latestMarkerId: string | undefined;

  for (const entry of entries) {
    if (!isValidCoverageEntry(entry, customType)) continue;
    const coveredIndex = idToIndex.get(entry.data.coversUpToId);
    if (coveredIndex === undefined) continue;
    if (coveredIndex > latestIndex) {
      latestIndex = coveredIndex;
      latestMarkerId = entry.data.coversUpToId;
    }
  }

  return latestMarkerId;
}

export function earlierCoverageMarkerId(
  entries: Entry[],
  firstId: string | undefined,
  secondId: string | undefined,
): string | undefined {
  if (!firstId) return secondId;
  if (!secondId) return firstId;

  const idToIndex = entryIndexById(entries);
  const firstIndex = idToIndex.get(firstId);
  const secondIndex = idToIndex.get(secondId);
  if (firstIndex === undefined) return secondIndex === undefined ? undefined : secondId;
  if (secondIndex === undefined) return firstId;
  return firstIndex <= secondIndex ? firstId : secondId;
}

export function rawTokensAfterIndex(entries: Entry[], index: number): number {
  let total = 0;
  for (let i = Math.max(0, index + 1); i < entries.length; i++) {
    if (isSourceEntry(entries[i])) total += estimateEntryTokens(entries[i]);
  }
  return total;
}

export function rawTokensSinceCoverage(entries: Entry[], customType: V3MemoryCustomType): number {
  return rawTokensAfterIndex(entries, latestCoverageIndex(entries, customType));
}

export function rawTokensSinceObservationCoverage(entries: Entry[]): number {
  return rawTokensSinceCoverage(entries, OM_OBSERVATIONS_RECORDED);
}

export function rawTokensSinceReflectionCoverage(entries: Entry[]): number {
  return rawTokensSinceCoverage(entries, OM_REFLECTIONS_RECORDED);
}

export function rawTokensSinceDropCoverage(entries: Entry[]): number {
  return rawTokensSinceCoverage(entries, OM_OBSERVATIONS_DROPPED);
}

/**
 * The live observation pool: every recorded observation that still counts
 * against the pool budget.
 *
 * Starts from `foldLedger(entries).activeObservations` (branch records minus
 * drop tombstones) and then folds in `pending.observationBatches`, which is
 * where manual mode keeps records instead of the branch. Two rules keep the
 * merged set honest:
 *
 * - dedup by id, branch first: an observation that exists in both universes
 *   counts once, and pending records the ledger already tombstoned are never
 *   restored;
 * - pending drop results (`pending.droppedBatches`, or `pending.dropped` for
 *   files written before batches existed) tombstone whatever they name,
 *   pending or branch.
 *
 * Pending records missing `id`/`content`/`tokenCount` are skipped rather than
 * coerced, so a hand-edited or half-written pending file cannot corrupt a
 * token sum.
 *
 * Scope is the caller's decision, not this helper's: a pressure-triggered run
 * hands the whole set to the dropper, while a cadence-triggered run narrows to
 * the post-last-drop delta at the call site (see `runDropperStage`).
 */
export function livePoolObservations(entries: Entry[], pending?: PendingOMState): Observation[] {
  const folded = foldLedger(entries);
  const pool = new Map(
    folded.activeObservations.map((observation) => [observation.id, observation]),
  );
  // Branch unanchored markers arrive folded above; manual-mode kept facts live
  // in unanchoredBatches (no coverage point, so never in observationBatches).
  for (const batch of [
    ...(pending?.observationBatches ?? []),
    ...(pending?.unanchoredBatches ?? []),
  ]) {
    const data = batch.data as { observations?: unknown } | undefined;
    if (!Array.isArray(data?.observations)) continue;
    for (const value of data.observations) {
      if (typeof value !== "object" || value === null) continue;
      const observation = value as Partial<Observation>;
      if (
        typeof observation.id !== "string" ||
        typeof observation.content !== "string" ||
        typeof observation.tokenCount !== "number" ||
        folded.droppedObservationIds.has(observation.id) ||
        pool.has(observation.id)
      ) {
        continue;
      }
      pool.set(observation.id, observation as Observation);
    }
  }
  // Supersession from pending observations retires pool members (branch or
  // pending) the same way a branch record's would.
  const superseded = new Set<string>();
  for (const observation of pool.values()) {
    for (const id of supersededIds(observation)) superseded.add(id);
  }
  for (const id of superseded) pool.delete(id);

  const dropped = pending?.droppedBatches?.length
    ? pending.droppedBatches
    : pending?.dropped
      ? [pending.dropped]
      : [];
  for (const batch of dropped) {
    const data = batch.data as { observationIds?: unknown } | undefined;
    if (!Array.isArray(data?.observationIds)) continue;
    for (const id of data.observationIds) {
      if (typeof id === "string") pool.delete(id);
    }
  }
  return [...pool.values()];
}

/**
 * Canonical observation-pool measurement shared by the dropper trigger — both
 * the `dropperPoolFullnessThreshold` gate and the `dropperPressureThreshold`
 * pressure basis — and the user-facing pool displays (`/context memory`,
 * the footer P gauge). All of them sum the same `livePoolObservations` set, so
 * no surface can drift onto a different token basis or dedup rule.
 *
 * `pending` is explicit at every call site so a caller cannot obtain the
 * number without stating which universe it means: the trigger and the memory
 * command pass pending in manual mode, while the footer P gauge deliberately
 * measures the branch alone (#120).
 *
 * Sums the stored `tokenCount` (content-only, recorded at write time with the
 * CJK-aware `estimateStringTokens`, #106) so all callers move together if that
 * basis ever changes.
 */
export function observationPoolTokens(
  entries: Entry[],
  pending?: PendingOMState,
): { tokens: number; count: number } {
  const pool = livePoolObservations(entries, pending);
  return {
    tokens: pool.reduce((sum, observation) => sum + observation.tokenCount, 0),
    count: pool.length,
  };
}

export function findLastCompactionIndex(entries: Entry[]): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].type === "compaction") return i;
  }
  return -1;
}

/**
 * Index of the last assistant message with valid usage at or before
 * `beforeIndex` (inclusive) within the range starting at `fromIndex`
 * (inclusive), or -1.
 *
 * The compaction entry itself is never a usage source (its summary call
 * carries pre-compaction usage, see realContextTokens).
 */
export function lastValidUsageIndex(entries: Entry[], beforeIndex: number, fromIndex = 0): number {
  for (let i = Math.min(beforeIndex, entries.length - 1); i >= fromIndex; i--) {
    if (getUsageTokens(entries[i].message) !== undefined) return i;
  }
  return -1;
}

/**
 * Real context tokens for the branch: the last valid assistant usage
 * strictly after the latest compaction entry, plus the chars/4 estimate
 * for source entries after it.
 *
 * Returns undefined when there is no measurable baseline (no compaction
 * and no valid usage anywhere; or a compaction with no valid assistant
 * response after it). Never counts usage from before the latest
 * compaction: after compaction, that usage reflects the pre-compaction
 * context size.
 */
export function realContextTokens(entries: Entry[]): number | undefined {
  const compactionIndex = findLastCompactionIndex(entries);
  const scanStart = compactionIndex === -1 ? 0 : compactionIndex + 1;
  const usageIndex = lastValidUsageIndex(entries, entries.length - 1, scanStart);
  if (usageIndex === -1) return undefined;

  const usage = getUsageTokens(entries[usageIndex].message);
  if (usage === undefined) return undefined;
  return usage + rawTokensAfterIndex(entries, usageIndex);
}

export function rawTokensSinceLastCompaction(entries: Entry[]): number {
  const real = realContextTokens(entries);
  if (real !== undefined) return real;

  const compactionIndex = findLastCompactionIndex(entries);
  if (compactionIndex === -1) return rawTokensAfterIndex(entries, -1);

  const firstKeptEntryId = entries[compactionIndex].firstKeptEntryId;
  const firstKeptIndex = entryIndexForId(entries, firstKeptEntryId);

  if (firstKeptIndex === -1) return rawTokensAfterIndex(entries, compactionIndex);
  return rawTokensAfterIndex(entries, firstKeptIndex - 1);
}

/**
 * Extract observations created since the given entry index.
 * Walks the branch and collects observations from OM_OBSERVATIONS_RECORDED
 * entries that were appended AFTER the given index. Coverage-inert
 * OM_OBSERVATIONS_UNANCHORED markers are collected too: kept tail facts must
 * reach the reflector/dropper inputs, while every coverage scan keeps
 * ignoring them (they carry no coversUpToId).
 */
export function observationsCreatedAfterIndex(entries: Entry[], sinceIndex: number): Observation[] {
  const observations: Observation[] = [];
  const seen = new Set<string>();

  for (let i = sinceIndex + 1; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.type !== "custom") continue;
    if (
      entry.customType !== OM_OBSERVATIONS_RECORDED &&
      entry.customType !== OM_OBSERVATIONS_UNANCHORED
    )
      continue;
    if (!isObservationsRecordedData(entry.data) && !isObservationsUnanchoredData(entry.data))
      continue;
    for (const obs of entry.data.observations) {
      if (!seen.has(obs.id)) {
        seen.add(obs.id);
        observations.push(obs);
      }
    }
  }
  return observations;
}

/**
 * Extract reflections created since the given entry index.
 */
export function reflectionsCreatedAfterIndex(entries: Entry[], sinceIndex: number): Reflection[] {
  const reflections: Reflection[] = [];
  const seen = new Set<string>();

  for (let i = sinceIndex + 1; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.type !== "custom") continue;
    if (entry.customType !== OM_REFLECTIONS_RECORDED) continue;
    if (!isReflectionsRecordedData(entry.data)) continue;
    for (const ref of entry.data.reflections) {
      if (!seen.has(ref.id)) {
        seen.add(ref.id);
        reflections.push(ref);
      }
    }
  }
  return reflections;
}

/**
 * Build a compact one-line summary of existing observations for context.
 * Capped at maxTokens.
 */
export function buildExistingObservationsSummary(
  observations: Observation[],
  maxTokens: number,
): string {
  const lines: string[] = [];
  let tokens = 0;
  for (const obs of observations) {
    const line = `[${obs.id}] ${obs.timestamp} [${obs.relevance}] ${obs.content}`;
    const lineTokens = Math.ceil(line.length / 4);
    if (tokens + lineTokens > maxTokens && lines.length > 0) break;
    lines.push(line);
    tokens += lineTokens;
  }
  return lines.join("\n");
}

/**
 * Build a compact one-line summary of existing reflections for context.
 * Preserves legacy prefix selection, including its first-record allowance.
 * Charges the supplied rendering, so annotations consume the same budget.
 */
export function selectExistingReflections(
  reflections: Reflection[],
  maxTokens: number,
  render = reflectionToSummaryLine,
): Reflection[] {
  const selected: Reflection[] = [];
  let tokens = 0;
  for (const ref of reflections) {
    const lineTokens = estimateStringTokens(render(ref));
    if (tokens + lineTokens > maxTokens && selected.length > 0) break;
    selected.push(ref);
    tokens += lineTokens;
  }
  return selected;
}

export function buildExistingReflectionsSummary(
  reflections: Reflection[],
  maxTokens: number,
  render = reflectionToSummaryLine,
): string {
  return selectExistingReflections(reflections, maxTokens, render)
    .map((reflection) => render(reflection))
    .join("\n");
}
