// Forked from pi-blackhole v0.6.0 src/core/source-anchors.ts (MIT, © 2026 k0valik).
/**
 * Exact source anchors for compaction summaries.
 *
 * A source anchor is the union of cited, lineage-visible message entries,
 * rendered as session-global `#N` refs. Consecutive indices coalesce into a
 * range; disjoint runs stay separate. There is no bounding span and no cap.
 */
export interface SourceAnchorContext {
  readonly indexByEntryId: ReadonlyMap<string, number>;
  readonly lineageEntryIds: ReadonlySet<string>;
}

/** Map source entry ids to unique, sorted, lineage-visible global indices. */
export function visibleSourceIndices(
  sourceEntryIds: readonly string[],
  context: SourceAnchorContext,
): number[] {
  const indices = new Set<number>();
  for (const entryId of sourceEntryIds) {
    if (!context.lineageEntryIds.has(entryId)) continue;
    const index = context.indexByEntryId.get(entryId);
    if (index !== undefined) indices.add(index);
  }
  return [...indices].sort((a, b) => a - b);
}

/**
 * Format sorted or unsorted indices as `#30,#420-422,#531`.
 * A single index is never rendered as a range.
 */
export function formatAnchorIndices(indices: readonly number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";

  const runs: Array<[number, number]> = [];
  let start = sorted[0]!;
  let end = start;
  for (const index of sorted.slice(1)) {
    if (index === end + 1) {
      end = index;
      continue;
    }
    runs.push([start, end]);
    start = index;
    end = index;
  }
  runs.push([start, end]);

  return runs.map(([from, to]) => (from === to ? `#${from}` : `#${from}-${to}`)).join(",");
}

/** Format a record's exact source anchors, or undefined when none are visible. */
export function formatSourceAnchors(
  sourceEntryIds: readonly string[],
  context: SourceAnchorContext,
): string | undefined {
  const formatted = formatAnchorIndices(visibleSourceIndices(sourceEntryIds, context));
  return formatted.length > 0 ? formatted : undefined;
}
