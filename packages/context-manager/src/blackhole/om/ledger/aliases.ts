// Forked from pi-blackhole v0.6.0 src/om/ledger/aliases.ts (MIT, © 2026 k0valik).
/**
 * Sticky session aliases for observational memory records.
 *
 * Aliases are derived from the immutable `om.folded` details of compaction
 * entries on the active lineage. They are never stored on ledger records and
 * old compaction entries are never rewritten.
 */
import {
  type Entry,
  isMemoryDetails,
  type MemoryDetails,
  type Observation,
  type Reflection,
} from "./types.js";

export interface AliasMap {
  readonly byId: ReadonlyMap<string, string>;
  readonly nextNumber: number;
}

export function memoryDetailsFromCompaction(entry: Entry): MemoryDetails | undefined {
  if (entry.type !== "compaction") return undefined;
  if (isMemoryDetails(entry.details)) return entry.details;
  if (entry.details && typeof entry.details === "object" && !Array.isArray(entry.details)) {
    const nested = (entry.details as Record<string, unknown>)["om.folded"];
    if (isMemoryDetails(nested)) return nested;
  }
  return undefined;
}

function aliasNumber(alias: string): number | undefined {
  if (!/^m[1-9]\d*$/.test(alias)) return undefined;
  const number = Number.parseInt(alias.slice(1), 10);
  return Number.isSafeInteger(number) ? number : undefined;
}

function nextNumberFor(byId: ReadonlyMap<string, string>, fallback: number): number {
  let next = fallback;
  for (const alias of byId.values()) {
    const number = aliasNumber(alias);
    if (number !== undefined && number >= next) next = number + 1;
  }
  return next;
}

/**
 * Build the sticky alias map from compactions already on the active branch.
 * Render order is reflections first, then observations. First assignment wins.
 */
export function buildAliasMap(entries: readonly Entry[]): AliasMap {
  const byId = new Map<string, string>();
  let nextNumber = 1;

  for (const entry of entries) {
    const details = memoryDetailsFromCompaction(entry);
    if (!details) continue;
    for (const reflection of details.reflections) {
      if (byId.has(reflection.id)) continue;
      byId.set(reflection.id, `m${nextNumber}`);
      nextNumber++;
    }
    for (const observation of details.observations) {
      if (byId.has(observation.id)) continue;
      byId.set(observation.id, `m${nextNumber}`);
      nextNumber++;
    }
  }

  return { byId, nextNumber };
}

/**
 * Assign aliases to records that survived pool selection. Existing aliases are
 * preserved; new records receive the next free numbers in render order.
 */
export function assignAliasesForSelection(
  prior: AliasMap,
  reflections: readonly Reflection[],
  observations: readonly Observation[],
): AliasMap {
  const byId = new Map(prior.byId);
  let nextNumber = nextNumberFor(byId, prior.nextNumber);

  for (const reflection of reflections) {
    if (byId.has(reflection.id)) continue;
    byId.set(reflection.id, `m${nextNumber}`);
    nextNumber++;
  }
  for (const observation of observations) {
    if (byId.has(observation.id)) continue;
    byId.set(observation.id, `m${nextNumber}`);
    nextNumber++;
  }

  return { byId, nextNumber };
}

export function aliasFor(map: AliasMap, id: string): string | undefined {
  return map.byId.get(id);
}
