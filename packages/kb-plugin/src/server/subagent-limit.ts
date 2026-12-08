/**
 * The subagents extension's configured spawn concurrency (`maxConcurrent`), read from the producer's settings file
 * `~/.pi/agent/extensions/pi-dashboard-subagents/config.json`. Mirrors producer 0.6.0's `coerceMaxConcurrent`
 * (`subagents-plugin/src/server/producer-file.ts` `clampMaxConcurrent`): a finite number is floored and capped at 64,
 * a negative one runs as the default 4, absent / unparseable / non-numeric → the default 4. `0` = unlimited.
 * Read per request (the file is tiny and the user may change it between requests).
 * See change: redesign-kb-folder-page-and-stale-resolver (design D4/D5).
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DEFAULT_LIMIT = 4;
const MAX_LIMIT = 64;

export function readSubagentLimit(home: string = homedir()): number {
  try {
    const raw = JSON.parse(readFileSync(join(home, ".pi", "agent", "extensions", "pi-dashboard-subagents", "config.json"), "utf8")) as { maxConcurrent?: unknown } | null;
    const v = raw?.maxConcurrent;
    if (typeof v !== "number" || !Number.isFinite(v)) return DEFAULT_LIMIT;
    return v < 0 ? DEFAULT_LIMIT : Math.min(MAX_LIMIT, Math.floor(v));
  } catch {
    return DEFAULT_LIMIT;
  }
}
