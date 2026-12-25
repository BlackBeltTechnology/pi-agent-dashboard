// Forked from pi-blackhole v0.6.0 src/om/ledger/projection.ts (MIT, © 2026 k0valik).
/**
 * Compaction projection — builds projection slices for compaction events.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (src/session-ledger/projection.ts)
 * Modified: nested snapshots, bounded output, and compact-all coverage.
 */
import {
  makeReflectionRenderer,
  renderOptionsFromConfig,
  selectPriorObservations,
  selectReflectionPool,
} from "./render-summary.js";
import {
  type Entry,
  isMemoryDetails,
  isObservationsDroppedEntry,
  isObservationsRecordedEntry,
  isObservationsUnanchoredEntry,
  isReflectionsRecordedEntry,
  type MemoryDetails,
  type Observation,
  OM_FOLDED,
  type Reflection,
  type Relevance,
  supersededIds,
} from "./types.js";

export type Projection = {
  observations: Observation[];
  reflections: Reflection[];
};

export type ProjectionDiff = {
  observationsOnlyInFull: Observation[];
  reflectionsOnlyInFull: Reflection[];
  droppedOnlyInFull: Observation[];
};

export type CompactionProjectionConfig = {
  reflectionTimestamps?: boolean;
  reflectionSupersedes?: boolean;
  observationsPoolMaxTokens: number;
  reflectionsPoolMaxTokens?: number;
  fullFoldAlways?: boolean;
  /** Budget renderer overrides; final rendering remains the caller's job. */
  renderObservation?: (observation: Observation) => string;
  renderReflection?: (reflection: Reflection) => string;
};

export type CompactionProjection = Projection & {
  fullFold: boolean;
  details: MemoryDetails;
  /** Priority reflections that could not fit the bounded pool (#208). */
  priorityOverflow: Reflection[];
};

type ProjectionBoundary = { kind: "entry"; entryId: string } | { kind: "tip" } | { kind: "none" };

type ProjectionFoldOptions = {
  observationsBoundary: ProjectionBoundary;
  reflectionsBoundary: ProjectionBoundary;
  dropsBoundary: ProjectionBoundary;
  /** Retire reflections named by a projected reflection's `supersedes`. */
  retireSupersededReflections?: boolean;
};

function entryIndexById(entries: Entry[]): Map<string, number> {
  const indexes = new Map<string, number>();
  for (let i = 0; i < entries.length; i++) indexes.set(entries[i].id, i);
  return indexes;
}

function entryBoundary(entryId: string): ProjectionBoundary {
  return { kind: "entry", entryId };
}

function tipBoundary(): ProjectionBoundary {
  return { kind: "tip" };
}

function noneBoundary(): ProjectionBoundary {
  return { kind: "none" };
}

function boundaryIndex(
  entries: Entry[],
  indexes: Map<string, number>,
  boundary: ProjectionBoundary,
): number {
  if (boundary.kind === "tip") return entries.length - 1;
  if (boundary.kind === "none") return -1;
  return indexes.get(boundary.entryId) ?? -1;
}

function coverageIndex(
  entry: Entry & { data: { coversUpToId: string } },
  indexes: Map<string, number>,
): number {
  return indexes.get(entry.data.coversUpToId) ?? -1;
}

function isAtOrBefore(index: number, boundaryIndex: number): boolean {
  return index >= 0 && boundaryIndex >= 0 && index <= boundaryIndex;
}

function isCoveredAtOrBefore(
  entry: Entry & { data: { coversUpToId: string } },
  indexes: Map<string, number>,
  boundaryIndex: number,
): boolean {
  return isAtOrBefore(coverageIndex(entry, indexes), boundaryIndex);
}

/**
 * An observation of a batch that straddles the boundary joins the projection
 * only when every cited source is provably at or before it. A source that is
 * missing from the branch cannot be placed, so the observation stays out
 * (the whole-batch rule it replaces) rather than being guessed in. Observations
 * with a source past the boundary stay in the kept tail and are projected by
 * the compaction whose boundary reaches them.
 */
function isObservationWithinBoundary(
  observation: Observation,
  indexes: Map<string, number>,
  boundaryIndex: number,
): boolean {
  return (
    observation.sourceEntryIds.length > 0 &&
    observation.sourceEntryIds.every((id) => isAtOrBefore(indexes.get(id) ?? -1, boundaryIndex))
  );
}

function foldProjection(entries: Entry[], options: ProjectionFoldOptions): Projection {
  const indexes = entryIndexById(entries);
  const observationsBoundary = boundaryIndex(entries, indexes, options.observationsBoundary);
  const reflectionsBoundary = boundaryIndex(entries, indexes, options.reflectionsBoundary);
  const dropsBoundary = boundaryIndex(entries, indexes, options.dropsBoundary);
  const observations: Observation[] = [];
  const reflections: Reflection[] = [];
  const observationsById = new Set<string>();
  const reflectionsById = new Set<string>();
  const droppedObservationIds = new Set<string>();
  let placedObservationIds: Set<string> | undefined;

  for (const entry of entries) {
    if (isObservationsRecordedEntry(entry)) {
      const covered = isCoveredAtOrBefore(entry, indexes, observationsBoundary);
      const straddles = !covered && coverageIndex(entry, indexes) > observationsBoundary;
      if (!covered && !straddles) continue;
      for (const observation of entry.data.observations) {
        if (straddles && !isObservationWithinBoundary(observation, indexes, observationsBoundary))
          continue;
        if (observationsById.has(observation.id)) continue;
        observationsById.add(observation.id);
        observations.push(observation);
      }
      continue;
    }

    // Coverage-inert kept facts join the projection by marker position (they
    // claim no coverage point of their own): a marker at or before the
    // observations boundary contributes, one past it does not.
    if (isObservationsUnanchoredEntry(entry)) {
      const markerIndex = indexes.get(entry.id) ?? -1;
      if (isAtOrBefore(markerIndex, observationsBoundary)) {
        for (const observation of entry.data.observations) {
          if (observationsById.has(observation.id)) continue;
          observationsById.add(observation.id);
          observations.push(observation);
        }
      }
      continue;
    }

    if (isReflectionsRecordedEntry(entry)) {
      const covered = isCoveredAtOrBefore(entry, indexes, reflectionsBoundary);
      const straddles = !covered && coverageIndex(entry, indexes) > reflectionsBoundary;
      if (!covered && !straddles) continue;
      // A straddling run keeps only reflections whose every supporting
      // observation is placed at or before the boundary.
      if (straddles)
        placedObservationIds ??= observationIdsWithinBoundary(
          entries,
          indexes,
          reflectionsBoundary,
        );
      for (const reflection of entry.data.reflections) {
        if (
          straddles &&
          (reflection.supportingObservationIds.length === 0 ||
            !reflection.supportingObservationIds.every((id) => placedObservationIds?.has(id)))
        )
          continue;
        if (reflectionsById.has(reflection.id)) continue;
        reflectionsById.add(reflection.id);
        reflections.push(reflection);
      }
      continue;
    }

    if (isObservationsDroppedEntry(entry) && isCoveredAtOrBefore(entry, indexes, dropsBoundary)) {
      for (const observationId of entry.data.observationIds)
        droppedObservationIds.add(observationId);
    }
  }

  // Supersession is scoped to what the projection holds: a superseder outside
  // the boundary does not hide anything.
  for (const observation of observations) {
    for (const id of supersededIds(observation)) {
      if (observationsById.has(id)) droppedObservationIds.add(id);
    }
  }

  // Scoped to what the projection holds: a superseder outside the boundary
  // retires nothing.
  const retiredReflectionIds = new Set<string>();
  if (options.retireSupersededReflections) {
    for (const reflection of reflections) {
      for (const id of supersededIds(reflection)) {
        if (reflectionsById.has(id)) retiredReflectionIds.add(id);
      }
    }
  }

  return {
    observations: observations.filter((observation) => !droppedObservationIds.has(observation.id)),
    reflections: reflections.filter((reflection) => !retiredReflectionIds.has(reflection.id)),
  };
}

/**
 * Ids of the observations that are provably placed at or before the boundary,
 * by their cited sources (recorded batches) or marker position (unanchored).
 */
function observationIdsWithinBoundary(
  entries: Entry[],
  indexes: Map<string, number>,
  boundaryIndex: number,
): Set<string> {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (isObservationsRecordedEntry(entry)) {
      for (const observation of entry.data.observations) {
        const sources = observation.sourceEntryIds;
        if (
          sources.length > 0 &&
          sources.every((id) => isAtOrBefore(indexes.get(id) ?? -1, boundaryIndex))
        )
          ids.add(observation.id);
      }
    } else if (
      isObservationsUnanchoredEntry(entry) &&
      isAtOrBefore(indexes.get(entry.id) ?? -1, boundaryIndex)
    ) {
      for (const observation of entry.data.observations) ids.add(observation.id);
    }
  }
  return ids;
}

function projectionFromMemoryDetails(details: MemoryDetails): Projection {
  return {
    observations: [...details.observations],
    reflections: [...details.reflections],
  };
}

function latestV3CompactionDetails(entries: Entry[]): MemoryDetails | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.type !== "compaction") continue;
    const details = unwrapMemoryDetails(entry);
    if (details) return details;
  }
  return undefined;
}

export function fullProjection(
  entries: Entry[],
  upToEntryId?: string,
  retireSupersededReflections = false,
): Projection {
  const boundary = upToEntryId ? entryBoundary(upToEntryId) : tipBoundary();
  return foldProjection(entries, {
    retireSupersededReflections,
    observationsBoundary: boundary,
    reflectionsBoundary: boundary,
    dropsBoundary: boundary,
  });
}

export function visibleProjection(
  entries: Entry[],
  upToEntryId?: string,
  retireSupersededReflections = false,
): Projection {
  if (!upToEntryId) {
    const details = latestV3CompactionDetails(entries);
    if (details) return projectionFromMemoryDetails(details);
    // No compaction has run yet — show everything so the user sees
    // recorded data until first /context compact creates a proper snapshot.
    return fullProjection(entries, undefined, retireSupersededReflections);
  }

  return buildCompactionProjection(entries, upToEntryId, {
    observationsPoolMaxTokens: Number.POSITIVE_INFINITY,
    reflectionSupersedes: retireSupersededReflections,
  });
}

function unwrapMemoryDetails(entry: Entry): MemoryDetails | undefined {
  if (isMemoryDetails(entry.details)) return entry.details;
  if (entry.details && typeof entry.details === "object" && !Array.isArray(entry.details)) {
    const nested = (entry.details as Record<string, unknown>)["om.folded"];
    if (isMemoryDetails(nested)) return nested;
  }
  return undefined;
}

export function latestFullFoldBoundaryId(entries: Entry[]): string | undefined {
  const indexes = entryIndexById(entries);
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry.type !== "compaction") continue;
    const details = unwrapMemoryDetails(entry);
    if (!details) continue;
    if (!details.fullFold) continue;
    // Compact-all covered the branch at this checkpoint, not today's tip.
    if (entry.firstKeptEntryId === "") return entry.id;
    if (!entry.firstKeptEntryId || !indexes.has(entry.firstKeptEntryId)) continue;
    return entry.firstKeptEntryId;
  }
  return undefined;
}

export function buildCompactionProjection(
  entries: Entry[],
  firstKeptEntryId: string,
  config: CompactionProjectionConfig,
): CompactionProjection {
  const compactAll = firstKeptEntryId === "";
  const outputBoundary = compactAll ? tipBoundary() : entryBoundary(firstKeptEntryId);
  const fullFoldBoundaryId = latestFullFoldBoundaryId(entries);
  const maintenanceBoundary = compactAll
    ? tipBoundary()
    : fullFoldBoundaryId
      ? entryBoundary(fullFoldBoundaryId)
      : config.fullFoldAlways
        ? outputBoundary
        : noneBoundary();
  const retireSupersededReflections = config.reflectionSupersedes === true;
  const normalProjection = foldProjection(entries, {
    retireSupersededReflections,
    observationsBoundary: outputBoundary,
    reflectionsBoundary: maintenanceBoundary,
    dropsBoundary: maintenanceBoundary,
  });
  // Boundary-scoped, not the live pool: this sum answers "what would survive
  // this compaction" (observations inside the output boundary). It deliberately
  // differs from observationPoolTokens(), which measures the live active pool.
  const observationTokens = normalProjection.observations.reduce(
    (total, observation) => total + observation.tokenCount,
    0,
  );
  const fullFold = observationTokens >= config.observationsPoolMaxTokens;
  let projection = fullFold
    ? fullProjection(entries, firstKeptEntryId, retireSupersededReflections)
    : normalProjection;

  // Support-relevance lookup for priority tiering (#208): built from the
  // folded active observations — supersession and drops are already applied
  // by the fold — and before render caps, so tiering never depends on what
  // the observation cap happens to keep.
  const supportRelevance = new Map<string, Relevance>();
  for (const observation of projection.observations)
    supportRelevance.set(observation.id, observation.relevance);

  // Output limits are independent of stored-token full-fold maintenance.
  // Source records stay in the branch; raw/view callers can omit finite caps.
  if (config.observationsPoolMaxTokens > 0 && Number.isFinite(config.observationsPoolMaxTokens)) {
    projection = {
      observations: selectPriorObservations(
        projection.observations,
        config.observationsPoolMaxTokens,
        config.renderObservation,
      ),
      reflections: projection.reflections,
    };
  }

  let priorityOverflow: Reflection[] = [];
  if (
    config.reflectionsPoolMaxTokens !== undefined &&
    config.reflectionsPoolMaxTokens > 0 &&
    Number.isFinite(config.reflectionsPoolMaxTokens)
  ) {
    const pool = selectReflectionPool(
      projection.reflections,
      config.reflectionsPoolMaxTokens,
      supportRelevance,
      config.renderReflection ?? makeReflectionRenderer(renderOptionsFromConfig(config)),
    );
    projection = {
      ...projection,
      reflections: pool.selected,
    };
    priorityOverflow = pool.overflow;
  }

  const details: MemoryDetails = {
    type: OM_FOLDED,
    version: 1,
    fullFold,
    observations: projection.observations,
    reflections: projection.reflections,
  };

  return {
    fullFold,
    observations: projection.observations,
    reflections: projection.reflections,
    details,
    priorityOverflow,
  };
}

export function diffProjection(visible: Projection, full: Projection): ProjectionDiff {
  const visibleObservationIds = new Set(visible.observations.map((observation) => observation.id));
  const fullObservationIds = new Set(full.observations.map((observation) => observation.id));
  const visibleReflectionIds = new Set(visible.reflections.map((reflection) => reflection.id));

  return {
    observationsOnlyInFull: full.observations.filter(
      (observation) => !visibleObservationIds.has(observation.id),
    ),
    reflectionsOnlyInFull: full.reflections.filter(
      (reflection) => !visibleReflectionIds.has(reflection.id),
    ),
    droppedOnlyInFull: visible.observations.filter(
      (observation) => !fullObservationIds.has(observation.id),
    ),
  };
}
