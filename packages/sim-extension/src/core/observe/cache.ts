/**
 * Signal cache (design D7): one JSON file at `<agent-dir>/sim/state/cache/
 * sessions.json`, entries keyed by session path and valid while size + mtime
 * match. A run with no new or changed session files reads no JSONL.
 */
import path from "node:path";
import { readJson, writeJsonAtomic } from "../fsutil.js";
import { cacheRoot } from "../signature-index.js";
import type { SessionSignals } from "./sessions.js";

// 2: OracleRun.ok is boolean | null (add-session-step-table D12). 3: SessionSignals.check (redesign-sim-page-and-agent-checks D6a).
const VERSION = 3;

export interface SignalCache {
  version: number;
  files: Record<string, SessionSignals>;
}

const signalCachePath = (agent: string): string => path.join(cacheRoot(agent), "sessions.json");

export function readSignalCache(agent: string): SignalCache {
  const c = readJson<SignalCache>(signalCachePath(agent));
  return c && c.version === VERSION && c.files && typeof c.files === "object" ? c : { version: VERSION, files: {} };
}

export function writeSignalCache(agent: string, cache: SignalCache): void {
  writeJsonAtomic(signalCachePath(agent), cache);
}
