// Forked from pi-blackhole v0.5.20 src/om/ledger/types.ts (MIT, © 2026 k0valik).
/**
 * Observational memory ledger types — validated Entry, Observation, Reflection.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/session-ledger/types.ts)
 * Modified: optional evidence timestamps and supersede annotations.
 */
import type { ModelThinkingLevel } from "@earendil-works/pi-ai";

export const OM_OBSERVATIONS_RECORDED = "om.observations.recorded";
export const OM_OBSERVATIONS_COVERAGE = "om.observations.coverage";
export const OM_OBSERVATIONS_UNANCHORED = "om.observations.unanchored";
export const OM_REFLECTIONS_RECORDED = "om.reflections.recorded";
export const OM_OBSERVATIONS_DROPPED = "om.observations.dropped";
export const OM_FOLDED = "om.folded";

export const RELEVANCE_VALUES = ["low", "medium", "high", "critical"] as const;
export type Relevance = (typeof RELEVANCE_VALUES)[number];

export const MEMORY_ID_PATTERN = /^[a-f0-9]{12}$/i;

export type Entry = {
  type: string;
  id: string;
  timestamp?: string;
  message?: unknown;
  content?: unknown;
  customType?: string;
  summary?: unknown;
  fromId?: string;
  data?: unknown;
  details?: unknown;
  firstKeptEntryId?: string;
};

export type Observation = {
  id: string;
  content: string;
  timestamp: string;
  relevance: Relevance;
  sourceEntryIds: string[];
  tokenCount: number;
  /** Prior observation ids this one replaces. Optional: legacy records omit it. */
  supersedes?: string[];
};

export type Reflection = {
  timestamp?: string;
  supersedes?: string[];
  /** Optional durable-importance marker (#208): preserved in a full bounded
   *  pool ahead of ordinary reflections. Authoritative over support-derived
   *  tiering when present; never rendered in output text. */
  relevance?: Relevance;
  id: string;
  content: string;
  supportingObservationIds: string[];
  tokenCount: number;
};

export type ObservationsRecordedEntryData = WorkerDiagnostics & {
  observations: Observation[];
  coversUpToId: string;
  /** Delivered start of this batch. Legacy records omit it and use citation checks. */
  coversFromId?: string;
};

/** A fully delivered observer chunk that produced no observations. */
export type ObservationsCoverageEntryData = {
  coversFromId: string;
  coversUpToId: string;
};

/**
 * Coverage-inert observations: facts a turn-cap cut recorded without any
 * head-anchored prefix, kept so the work is not lost. Carries no coverage
 * claim, so no cursor or marker scan may advance on it — it only feeds the
 * observation pool (fold, preamble, reflector, dropper).
 */
export type ObservationsUnanchoredEntryData = WorkerDiagnostics & {
  observations: Observation[];
};

export type ReflectionsRecordedEntryData = WorkerDiagnostics & {
  reflections: Reflection[];
  coversUpToId: string;
};

export type ObservationsDroppedEntryData = WorkerDiagnostics & {
  observationIds: string[];
  coversUpToId: string;
};

/**
 * Provider usage aggregated over the run that produced an entry (or over the
 * batches behind one merged entry). Diagnostics only: entry validators ignore
 * it, and no worker prompt renderer reads it (#200).
 */
export type WorkerUsage = {
  calls: number;
  failedCalls: number;
  durationMs: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  modelsTried: string[];
};

/**
 * Diagnostic attribution for a memory entry. Optional throughout: legacy
 * entries omit it, and malformed values must never invalidate the record.
 */
export type WorkerDiagnostics = {
  /** Exact `<provider>/<id>` of the model that produced the entry. */
  model?: string;
  /** Pi thinking level used for the producing call. */
  thinking?: ModelThinkingLevel;
  usage?: WorkerUsage;
};

export type MemoryDetails = {
  type: typeof OM_FOLDED;
  version: 1;
  fullFold: boolean;
  observations: Observation[];
  reflections: Reflection[];
};

export type V3MemoryCustomType =
  | typeof OM_OBSERVATIONS_RECORDED
  | typeof OM_REFLECTIONS_RECORDED
  | typeof OM_OBSERVATIONS_DROPPED;
// Deliberately excludes OM_OBSERVATIONS_UNANCHORED: coverage scans
// (latestCoverageIndex, rawTokensSinceCoverage) are parameterized by this
// type, and unanchored facts must never be a coverage basis.

export function isRelevance(value: unknown): value is Relevance {
  return typeof value === "string" && (RELEVANCE_VALUES as readonly string[]).includes(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString);
}

export function isMemoryId(value: unknown): value is string {
  return typeof value === "string" && MEMORY_ID_PATTERN.test(value);
}

function isTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * A complete usage snapshot. Diagnostics are best-effort: a malformed value is
 * simply not attached by the builders and never invalidates a memory record.
 */
export function isWorkerUsage(value: unknown): value is WorkerUsage {
  if (!isPlainRecord(value)) return false;
  return (
    isTokenCount(value.calls) &&
    isTokenCount(value.failedCalls) &&
    isTokenCount(value.durationMs) &&
    isTokenCount(value.input) &&
    isTokenCount(value.output) &&
    isTokenCount(value.cacheRead) &&
    isTokenCount(value.cacheWrite) &&
    Array.isArray(value.modelsTried) &&
    value.modelsTried.every(isNonEmptyString)
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object";
}

/**
 * Valid supersede targets of a record: well-formed ids other than its own.
 * Persisted annotations are optional, so a malformed value reads as "none"
 * and never invalidates the record.
 */
export function supersededIds(record: { id: string; supersedes?: unknown }): string[] {
  if (!Array.isArray(record.supersedes)) return [];
  return record.supersedes.filter((id): id is string => isMemoryId(id) && id !== record.id);
}

export function isObservation(value: unknown): value is Observation {
  if (!isPlainRecord(value)) return false;
  return (
    isMemoryId(value.id) &&
    isNonEmptyString(value.content) &&
    isNonEmptyString(value.timestamp) &&
    isRelevance(value.relevance) &&
    isNonEmptyStringArray(value.sourceEntryIds) &&
    isTokenCount(value.tokenCount)
  );
}

export function isReflection(value: unknown): value is Reflection {
  if (!isPlainRecord(value)) return false;
  return (
    isMemoryId(value.id) &&
    isNonEmptyString(value.content) &&
    !/\r|\n/.test(value.content) &&
    isNonEmptyStringArray(value.supportingObservationIds) &&
    isTokenCount(value.tokenCount) &&
    // Optional marker: absent on legacy records; a present value must be a
    // valid relevance, so a bogus string cannot masquerade as a priority
    // signal — the agent drops the invalid marker, validation drops the record.
    (value.relevance === undefined || isRelevance(value.relevance))
  );
}

export function isObservationsRecordedData(value: unknown): value is ObservationsRecordedEntryData {
  if (!isPlainRecord(value)) return false;
  return (
    Array.isArray(value.observations) &&
    value.observations.length > 0 &&
    value.observations.every(isObservation) &&
    isNonEmptyString(value.coversUpToId) &&
    (value.coversFromId === undefined || isNonEmptyString(value.coversFromId))
  );
}

export function isObservationsCoverageData(value: unknown): value is ObservationsCoverageEntryData {
  return (
    isPlainRecord(value) &&
    isNonEmptyString(value.coversFromId) &&
    isNonEmptyString(value.coversUpToId)
  );
}

export function isObservationsUnanchoredData(
  value: unknown,
): value is ObservationsUnanchoredEntryData {
  if (!isPlainRecord(value)) return false;
  return (
    Array.isArray(value.observations) &&
    value.observations.length > 0 &&
    value.observations.every(isObservation)
  );
}

export function isReflectionsRecordedData(value: unknown): value is ReflectionsRecordedEntryData {
  if (!isPlainRecord(value)) return false;
  return (
    Array.isArray(value.reflections) &&
    value.reflections.length > 0 &&
    value.reflections.every(isReflection) &&
    isNonEmptyString(value.coversUpToId)
  );
}

export function isObservationsDroppedData(value: unknown): value is ObservationsDroppedEntryData {
  if (!isPlainRecord(value)) return false;
  return isNonEmptyStringArray(value.observationIds) && isNonEmptyString(value.coversUpToId);
}

export function isMemoryDetails(value: unknown): value is MemoryDetails {
  if (!isPlainRecord(value)) return false;
  return (
    value.type === OM_FOLDED &&
    value.version === 1 &&
    typeof value.fullFold === "boolean" &&
    Array.isArray(value.observations) &&
    value.observations.every(isObservation) &&
    Array.isArray(value.reflections) &&
    value.reflections.every(isReflection)
  );
}

export function isObservationsRecordedEntry(entry: Entry): entry is Entry & {
  type: "custom";
  customType: typeof OM_OBSERVATIONS_RECORDED;
  data: ObservationsRecordedEntryData;
} {
  return (
    entry.type === "custom" &&
    entry.customType === OM_OBSERVATIONS_RECORDED &&
    isObservationsRecordedData(entry.data)
  );
}

export function isObservationsCoverageEntry(entry: Entry): entry is Entry & {
  type: "custom";
  customType: typeof OM_OBSERVATIONS_COVERAGE;
  data: ObservationsCoverageEntryData;
} {
  return (
    entry.type === "custom" &&
    entry.customType === OM_OBSERVATIONS_COVERAGE &&
    isObservationsCoverageData(entry.data)
  );
}

export function isObservationsUnanchoredEntry(entry: Entry): entry is Entry & {
  type: "custom";
  customType: typeof OM_OBSERVATIONS_UNANCHORED;
  data: ObservationsUnanchoredEntryData;
} {
  return (
    entry.type === "custom" &&
    entry.customType === OM_OBSERVATIONS_UNANCHORED &&
    isObservationsUnanchoredData(entry.data)
  );
}

export function isReflectionsRecordedEntry(entry: Entry): entry is Entry & {
  type: "custom";
  customType: typeof OM_REFLECTIONS_RECORDED;
  data: ReflectionsRecordedEntryData;
} {
  return (
    entry.type === "custom" &&
    entry.customType === OM_REFLECTIONS_RECORDED &&
    isReflectionsRecordedData(entry.data)
  );
}

export function isObservationsDroppedEntry(entry: Entry): entry is Entry & {
  type: "custom";
  customType: typeof OM_OBSERVATIONS_DROPPED;
  data: ObservationsDroppedEntryData;
} {
  return (
    entry.type === "custom" &&
    entry.customType === OM_OBSERVATIONS_DROPPED &&
    isObservationsDroppedData(entry.data)
  );
}

/**
 * Attach only well-formed diagnostics. A malformed value is dropped rather
 * than written: the memory record stays valid either way.
 */
function withWorkerDiagnostics<T extends object>(
  data: T,
  diagnostics: WorkerDiagnostics | undefined,
): T & WorkerDiagnostics {
  if (!diagnostics) return data;
  return {
    ...data,
    ...(isNonEmptyString(diagnostics.model) ? { model: diagnostics.model } : {}),
    ...(isNonEmptyString(diagnostics.thinking) ? { thinking: diagnostics.thinking } : {}),
    ...(isWorkerUsage(diagnostics.usage) ? { usage: diagnostics.usage } : {}),
  };
}

export function buildObservationsRecordedData(
  observations: Observation[],
  coversUpToId: string,
  coversFromId?: string,
  diagnostics?: WorkerDiagnostics,
): ObservationsRecordedEntryData | undefined {
  if (observations.length === 0 || !isNonEmptyString(coversUpToId)) return undefined;
  return withWorkerDiagnostics(
    {
      observations,
      coversUpToId,
      ...(isNonEmptyString(coversFromId) ? { coversFromId } : {}),
    },
    diagnostics,
  );
}

export function buildObservationsCoverageData(
  coversFromId: string,
  coversUpToId: string,
): ObservationsCoverageEntryData | undefined {
  if (!isNonEmptyString(coversFromId) || !isNonEmptyString(coversUpToId)) return undefined;
  return { coversFromId, coversUpToId };
}

export function buildObservationsUnanchoredData(
  observations: Observation[],
  diagnostics?: WorkerDiagnostics,
): ObservationsUnanchoredEntryData | undefined {
  if (observations.length === 0) return undefined;
  return withWorkerDiagnostics({ observations }, diagnostics);
}

export function buildReflectionsRecordedData(
  reflections: Reflection[],
  coversUpToId: string,
  diagnostics?: WorkerDiagnostics,
): ReflectionsRecordedEntryData | undefined {
  if (reflections.length === 0 || !isNonEmptyString(coversUpToId)) return undefined;
  return withWorkerDiagnostics({ reflections, coversUpToId }, diagnostics);
}

export function buildObservationsDroppedData(
  observationIds: string[],
  coversUpToId: string,
  diagnostics?: WorkerDiagnostics,
): ObservationsDroppedEntryData | undefined {
  if (observationIds.length === 0 || !isNonEmptyString(coversUpToId)) return undefined;
  return withWorkerDiagnostics({ observationIds, coversUpToId }, diagnostics);
}
