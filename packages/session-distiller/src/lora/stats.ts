/** Deterministic stats report written next to the dataset (task 7.3). */
import type { LoraExample, SplitName, SuccessLabel } from "./types.js";

const BUCKETS = [512, 1024, 2048, 4096, 8192, 16384, 32768];

export interface StatsReport {
  examples: Record<SplitName, number>;
  sessions: Record<SplitName, number>;
  taskTypes: Record<string, number>;
  tools: Record<string, number>;
  scanned: { sessions: number; episodes: number };
  lengthHistogram: Record<string, number>;
  successLabels: Record<SuccessLabel, number>;
  dedup: { kept: number; exact: number; near: number; embedding: number; ratio: number };
  dropped: Record<string, number>;
}

/** Own data property only: tool names such as `constructor` / `__proto__` must not hit the prototype. */
function bump(map: Record<string, number>, key: string, by = 1): void {
  const prev = Object.hasOwn(map, key) ? map[key] : 0;
  Object.defineProperty(map, key, { value: prev + by, enumerable: true, writable: true, configurable: true });
}

function sorted<T>(map: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
}

function bucketName(tokens: number): string {
  const hit = BUCKETS.find((b) => tokens <= b);
  return hit ? `<=${hit}` : `>${BUCKETS[BUCKETS.length - 1]}`;
}

export class StatsAccumulator {
  private readonly report: StatsReport = {
    examples: { train: 0, val: 0, test: 0 },
    sessions: { train: 0, val: 0, test: 0 },
    taskTypes: {},
    tools: {},
    scanned: { sessions: 0, episodes: 0 },
    lengthHistogram: Object.fromEntries([...BUCKETS.map((b) => `<=${b}`), `>${BUCKETS[BUCKETS.length - 1]}`].map((k) => [k, 0])),
    successLabels: { recovery: 0, "user-confirmed": 0, clean: 0 },
    dedup: { kept: 0, exact: 0, near: 0, embedding: 0, ratio: 0 },
    dropped: {},
  };
  private readonly sessionSplit = new Map<string, SplitName>();

  scan(what: "sessions" | "episodes"): void {
    this.report.scanned[what]++;
  }

  drop(reason: string, by = 1): void {
    if (by > 0) bump(this.report.dropped, reason, by);
  }

  add(example: LoraExample, split: SplitName): void {
    const r = this.report;
    r.examples[split]++;
    this.sessionSplit.set(example.sessionId, split);
    bump(r.taskTypes, example.meta.taskType);
    for (const t of example.meta.tools) bump(r.tools, t);
    bump(r.lengthHistogram, bucketName(example.meta.tokens));
    r.successLabels[example.meta.label]++;
  }

  finish(dedup: StatsReport["dedup"]): StatsReport {
    const r = this.report;
    for (const split of this.sessionSplit.values()) r.sessions[split]++;
    r.dedup = dedup;
    r.taskTypes = sorted(r.taskTypes);
    r.tools = sorted(r.tools);
    r.dropped = sorted(r.dropped);
    return r;
  }
}
