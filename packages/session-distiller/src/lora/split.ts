/**
 * Split by SESSION, never by turn (tasks 7.1-7.2): all examples of one
 * sessionId land in exactly one split. Held-out sets are drawn round-robin
 * across (project, task-type) strata so test spans projects and task types.
 */
import { createHash } from "node:crypto";
import type { SplitName } from "./types.js";

export interface SessionSummary {
  sessionId: string;
  project: string;
  /** The session's dominant task type. */
  taskType: string;
}

export interface SplitOptions {
  val?: number;
  test?: number;
  seed?: string;
}

function order(seed: string, id: string): string {
  return createHash("sha256").update(`${seed}:${id}`).digest("hex");
}

function heldOut(n: number, fraction: number): number {
  return n < 3 || fraction <= 0 ? 0 : Math.max(1, Math.round(n * fraction));
}

function assertFractions(opts: SplitOptions): void {
  for (const f of [opts.val, opts.test]) {
    if (f !== undefined && !(Number.isFinite(f) && f >= 0 && f <= 1)) throw new RangeError(`split fraction must be within [0,1]: ${f}`);
  }
}

/** Held-out session counts; always leaves at least one session in train. */
function quotas(n: number, opts: SplitOptions): { nTest: number; nVal: number } {
  let nTest = heldOut(n, opts.test ?? 0.05);
  let nVal = heldOut(n, opts.val ?? 0.05);
  while (nTest + nVal > n - 1 && nVal > 0) nVal--;
  while (nTest + nVal > n - 1 && nTest > 0) nTest--;
  return { nTest, nVal };
}

export function splitBySession(sessions: SessionSummary[], opts: SplitOptions = {}): Map<string, SplitName> {
  assertFractions(opts);
  const seed = opts.seed ?? "lora";
  const queues = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    const key = `${s.project}\u0000${s.taskType}`;
    const q = queues.get(key);
    if (q) q.push(s);
    else queues.set(key, [s]);
  }
  for (const q of queues.values()) q.sort((a, b) => order(seed, a.sessionId).localeCompare(order(seed, b.sessionId)));
  const strata = [...queues.keys()].sort();

  const { nTest, nVal } = quotas(sessions.length, opts);

  const out = new Map<string, SplitName>();
  /** One session per stratum per pass, so a held-out set spans strata before repeating one. */
  const take = (count: number, name: SplitName) => {
    for (let left = count; left > 0; ) {
      const picked = strata.map((key) => queues.get(key)?.shift()).filter((x): x is SessionSummary => !!x);
      if (!picked.length) return;
      for (const next of picked.slice(0, left)) out.set(next.sessionId, name);
      // sessions picked beyond `left` go back to the front of their stratum
      for (const extra of picked.slice(left)) queues.get(`${extra.project}\u0000${extra.taskType}`)?.unshift(extra);
      left -= picked.length;
    }
  };
  take(nTest, "test");
  take(nVal, "val");
  for (const q of queues.values()) for (const s of q) out.set(s.sessionId, "train");
  return out;
}
