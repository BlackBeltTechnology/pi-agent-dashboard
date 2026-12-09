/**
 * Counts-only stale-row triage: the body the triage worker thread runs (`triage-worker.mjs`).
 * Same stale-row set as `kb dox triage`, but no diffs are built and every git call is bounded and
 * lock-free (`buildWorkItems({ countOnly: true })`), so a request-path count never refreshes `.git/index`.
 * See change: redesign-kb-folder-page-and-stale-resolver (design D5).
 */
import { join } from "node:path";
import { buildWorkItems, doxLint, readStaleness } from "@blackbelt-technology/pi-dashboard-kb";

/** The counts of one triage pass. `withDiff` = rows with a recorded baseline; `agentsFiles` = AGENTS.md files holding them. */
export interface TriageCounts {
  stale: number;
  withDiff: number;
  noBaseline: number;
  agentsFiles: number;
}

/** The staleness sidecar of a folder (`dox-staleness.json`). */
export function stalenessFilePath(cwd: string): string {
  return join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json");
}

/** Count the stale DOX rows of `cwd`. Synchronous git work: call it only from a worker thread. */
export function computeTriageCounts(cwd: string): TriageCounts {
  const items = buildWorkItems({
    cwd,
    issues: doxLint({ cwd }).issues,
    staleness: readStaleness(stalenessFilePath(cwd)),
    countOnly: true,
  });
  const checkable = items.filter((i) => i.baselineFound);
  return {
    stale: items.length,
    withDiff: checkable.length,
    noBaseline: items.length - checkable.length,
    agentsFiles: new Set(checkable.map((i) => i.agentsFile)).size,
  };
}
