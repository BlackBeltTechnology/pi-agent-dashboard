// Pure-ish restart decision for _deferred-restart.mjs (importable for tests).
//
// restart := runsStopped AND ( piGone
//                              OR (completed AND noLiveRun AND pi alive >= EXIT_GRACE_MS after completion) )
// piGone   → automation run: the engine kills its pi after flow_complete (today's path).
// hand-run → an interactive pi never exits; completion + grace + no live run is enough.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const EXIT_GRACE_MS = 60_000;
/** Matches the automation stale-run sweep default: older "running" records are crashed. */
export const LIVE_RUN_MAX_AGE_MS = 30 * 60_000;

/**
 * @param {{ runsStopped: boolean, piGone: boolean, completed: boolean, noLiveRun: boolean, aliveMsSinceCompleted: number }} s
 * @returns {{ restart: true, branch: "piGone" | "hand-run" } | { restart: false }}
 */
export function decideRestart({ runsStopped, piGone, completed, noLiveRun, aliveMsSinceCompleted }) {
  if (!runsStopped) return { restart: false };
  if (piGone) return { restart: true, branch: "piGone" };
  if (completed && noLiveRun && aliveMsSinceCompleted >= EXIT_GRACE_MS) return { restart: true, branch: "hand-run" };
  return { restart: false };
}

/** Automation run records (read-only: the flow never writes here). */
export const runsDir = (projectRoot) => join(projectRoot, ".pi/automation/runs");

/** Every run.json (nested parent/child dirs) under `dir`. */
export function runRecords(dir, depth = 0, out = []) {
  if (depth > 3 || !existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) runRecords(p, depth + 1, out);
    else if (e.name === "run.json") out.push(p);
  }
  return out;
}

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Live automation runs (ANY automation) in this project: status "running" and
 * started less than LIVE_RUN_MAX_AGE_MS ago. Re-scan at every decision.
 * @returns {{ noLiveRun: boolean, live: string[] }}
 */
export function scanLiveRuns(projectRoot, now) {
  const live = runRecords(runsDir(projectRoot)).filter((f) => {
    const r = readJson(f);
    return r?.status === "running" && typeof r.startedAt === "number" && now - r.startedAt < LIVE_RUN_MAX_AGE_MS;
  });
  return { noLiveRun: live.length === 0, live };
}

/**
 * The flow completed in THIS run: report ran (`reportedAt`) and pi-flows wrote
 * `<resultsRoot>/.pi/flows/results/<flowName>.json` after the watcher started.
 */
export function isCompleted(resultsRoot, flowName, watcherStart, status) {
  if (!status?.reportedAt) return false;
  try {
    return statSync(join(resultsRoot, ".pi/flows/results", `${flowName}.json`)).mtimeMs > watcherStart;
  } catch {
    return false;
  }
}
