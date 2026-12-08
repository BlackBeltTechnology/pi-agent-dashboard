// Forked from pi-blackhole v0.5.20 src/om/ledger/fold.ts (MIT, © 2026 k0valik).
/**
 * Ledger folding — deduplicates observations/reflections and applies tombstones.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/session-ledger/fold.ts)
 * Modified: observation supersedes act as tombstones.
 */

import { debugLog } from "../debug-log.js";
import {
  type Entry,
  isObservationsDroppedData,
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
} from "./types.js";

export type FoldLedgerOptions = {
  /** Fold entries from branch root through this entry id, inclusive. Omit to fold through branch tip. */
  upToEntryId?: string;
};

export type FoldedLedger = {
  /** All first-valid observation records encountered through the fold boundary, including dropped observations. */
  observations: Observation[];
  /** Observation records not tombstoned by a folded drop entry. */
  activeObservations: Observation[];
  /** Tombstoned observation ids, including ids that may not have a corresponding folded observation. */
  droppedObservationIds: Set<string>;
  /** All first-valid reflection records encountered through the fold boundary. */
  reflections: Reflection[];
  /** All first-valid observation records by id, including dropped observations. */
  observationsById: Map<string, Observation>;
  /** All first-valid reflection records by id. */
  reflectionsById: Map<string, Reflection>;
};

function foldEndIndex(entries: Entry[], upToEntryId: string | undefined): number {
  if (!upToEntryId) return entries.length - 1;
  const idx = entries.findIndex((entry) => entry.id === upToEntryId);
  return idx === -1 ? entries.length - 1 : idx;
}

function isCustomEntry(entry: Entry, customType: string): boolean {
  return entry.type === "custom" && entry.customType === customType;
}

/**
 * Fold valid V3 memory ledger entries from the branch root through the target entry.
 *
 * Unknown custom entries, old V2 entries, invalid V3-shaped data, and compaction details are ignored.
 * Observations and reflections use first-valid-record-wins semantics. Drops are tombstones and are
 * retained even when the dropped id is unknown at the time of folding.
 */
export function foldLedger(entries: Entry[], options: FoldLedgerOptions = {}): FoldedLedger {
  const observationsById = new Map<string, Observation>();
  const reflectionsById = new Map<string, Reflection>();
  const droppedObservationIds = new Set<string>();
  const unknownCustomTypeCounts = new Map<string, number>();
  const endIdx = foldEndIndex(entries, options.upToEntryId);

  for (let i = 0; i <= endIdx; i++) {
    const entry = entries[i];
    if (!entry) continue;

    if (isCustomEntry(entry, OM_OBSERVATIONS_RECORDED)) {
      if (!isObservationsRecordedData(entry.data)) continue;
      for (const observation of entry.data.observations) {
        if (!observationsById.has(observation.id)) {
          observationsById.set(observation.id, observation);
        }
      }
      continue;
    }

    // Delivered empty ranges are progress metadata only, never ledger facts.
    if (isCustomEntry(entry, OM_OBSERVATIONS_COVERAGE)) continue;

    // Coverage-inert kept facts: they join the pool (and its first-wins
    // dedup) but carry no coverage claim, so no cursor or marker scan reads
    // them — only this pool does.
    if (isCustomEntry(entry, OM_OBSERVATIONS_UNANCHORED)) {
      if (!isObservationsUnanchoredData(entry.data)) continue;
      for (const observation of entry.data.observations) {
        if (!observationsById.has(observation.id)) {
          observationsById.set(observation.id, observation);
        }
      }
      continue;
    }

    if (isCustomEntry(entry, OM_REFLECTIONS_RECORDED)) {
      if (!isReflectionsRecordedData(entry.data)) continue;
      for (const reflection of entry.data.reflections) {
        if (!reflectionsById.has(reflection.id)) {
          reflectionsById.set(reflection.id, reflection);
        }
      }
      continue;
    }

    if (isCustomEntry(entry, OM_OBSERVATIONS_DROPPED)) {
      if (!isObservationsDroppedData(entry.data)) continue;
      for (const observationId of entry.data.observationIds) {
        droppedObservationIds.add(observationId);
      }
      continue;
    }

    // Unknown custom entries (other extensions sharing the session jsonl)
    // are silently skipped — counted here and reported as one aggregated
    // debug line per fold instead of one line per entry.
    if (entry.type === "custom" && entry.customType) {
      unknownCustomTypeCounts.set(
        entry.customType,
        (unknownCustomTypeCounts.get(entry.customType) ?? 0) + 1,
      );
    }
  }

  if (unknownCustomTypeCounts.size > 0) {
    debugLog("fold.unknown_custom_types", {
      counts: Object.fromEntries(unknownCustomTypeCounts),
    });
  }

  // A newer observation that names an older one retires it, exactly like a
  // drop tombstone but without touching dropper coverage markers.
  for (const observation of observationsById.values()) {
    for (const id of supersededIds(observation)) {
      if (observationsById.has(id)) droppedObservationIds.add(id);
    }
  }

  const observations = Array.from(observationsById.values());
  const activeObservations = observations.filter(
    (observation) => !droppedObservationIds.has(observation.id),
  );
  const reflections = Array.from(reflectionsById.values());

  return {
    observations,
    activeObservations,
    droppedObservationIds,
    reflections,
    observationsById,
    reflectionsById,
  };
}
