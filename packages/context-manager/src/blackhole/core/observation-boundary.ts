// Forked from pi-blackhole v0.6.0 src/core/observation-boundary.ts (MIT, © 2026 k0valik).

import { isSourceEntry, isSystemMessageEntry } from "../om/ledger/progress.js";
import {
  type Entry,
  isObservationsCoverageEntry,
  isObservationsRecordedEntry,
} from "../om/ledger/types.js";
import { isDeliveredSourceEntry } from "../om/serialize.js";

/** Completed ledger batches only. Never infer observation progress from a cut.
 * A batch must connect to the known prefix through its source anchors. Legacy
 * gaps or malformed anchors keep extra raw context rather than claiming it.
 */
export function observedPrefixIndex(entries: Entry[]): number {
  const indexes = new Map(entries.map((entry, index) => [entry.id, index]));
  const sources = entries.flatMap((entry, index) => (isSourceEntry(entry) ? [index] : []));
  let boundary = -1;
  for (const [markerIndex, entry] of entries.entries()) {
    const recorded = isObservationsRecordedEntry(entry);
    const coverageOnly = isObservationsCoverageEntry(entry);
    if (!recorded && !coverageOnly) continue;
    const data = entry.data;
    const end = indexes.get(data.coversUpToId);
    if (end === undefined || end <= boundary || end >= markerIndex || !isSourceEntry(entries[end]))
      continue;
    const next = sources.find(
      (index) => index > boundary && isDeliveredSourceEntry(entries[index]),
    );
    if (next === undefined) continue;
    if (data.coversFromId !== undefined) {
      const start = indexes.get(data.coversFromId);
      if (start === undefined) continue;
      // Pre-upgrade markers could anchor their range at Pi's leading system
      // prompt entry, which is no longer an observer source (#222). Accept that
      // legacy start only when it precedes the first delivered source; anchors
      // may still cite system entries recorded before the exclusion.
      const legacySystemStart = isSystemMessageEntry(entries[start]) && start < next;
      if (start !== next && !legacySystemStart) continue;
      if (start > end || (!isSourceEntry(entries[start]) && !legacySystemStart)) continue;
      if (recorded) {
        const anchors = entry.data.observations.flatMap((observation) =>
          observation.sourceEntryIds.map((id) => indexes.get(id)),
        );
        if (
          anchors.some(
            (index) =>
              index === undefined ||
              index < start ||
              index > end ||
              (!isSourceEntry(entries[index]) && !isSystemMessageEntry(entries[index])),
          )
        )
          continue;
      }
    } else {
      // Legacy marker: retain the stricter citation-anchored interpretation.
      if (!recorded) continue;
      const anchors = entry.data.observations.flatMap((observation) =>
        observation.sourceEntryIds.map((id) => indexes.get(id)),
      );
      if (
        anchors.some(
          (index) =>
            index === undefined ||
            index > end ||
            (!isSourceEntry(entries[index]) && !isSystemMessageEntry(entries[index])),
        ) ||
        !anchors.includes(next)
      )
        continue;
    }
    boundary = end;
  }
  return boundary;
}
