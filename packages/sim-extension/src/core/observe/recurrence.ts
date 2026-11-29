/**
 * Recurrence outcome of a signature prediction (design D7). Windows of `N`
 * finished sessions before / after the attempt; sessions spanning it
 * (including the recording session) are in neither. First matching row wins.
 */
import { cmp } from "../store.js";
import type { OutcomeResult } from "../types.js";

export interface WindowSession {
  startedAt: string;
  endedAt: string;
  signatures: readonly string[];
}

export interface Counts {
  nb: number;
  cb: number;
  na: number;
  ca: number;
}

export const FINISHED_AFTER_MS = 60 * 60 * 1000;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Count windows for one project. */
export function windowCounts(
  sessions: readonly WindowSession[],
  attemptAt: string,
  signature: string,
  n: number,
  now: number,
): Counts {
  const finished = (s: WindowSession) => Date.parse(s.endedAt) <= now - FINISHED_AFTER_MS;
  const before = sessions
    .filter((s) => s.endedAt < attemptAt)
    .sort((a, b) => cmp(b.endedAt, a.endedAt))
    .slice(0, n);
  const after = sessions
    .filter((s) => s.startedAt > attemptAt && finished(s))
    .sort((a, b) => cmp(a.startedAt, b.startedAt))
    .slice(0, n);
  return {
    nb: before.length,
    cb: before.filter((s) => s.signatures.includes(signature)).length,
    na: after.length,
    ca: after.filter((s) => s.signatures.includes(signature)).length,
  };
}

/** Decision table; `pending` until `na ≥ N` or the attempt is ≥ 30 days old. */
export function recurrenceResult(c: Counts, n: number, attemptAgeMs: number): OutcomeResult | "pending" {
  if (c.na < n && attemptAgeMs < MAX_AGE_MS) return "pending";
  if (c.cb < 2) return "inconclusive";
  if (c.na === 0) return "inconclusive";
  if (c.ca === 0) return "fixed";
  if (c.ca / c.na <= c.cb / c.nb / 2) return "reduced";
  return "missed";
}

/** Global scope: pool over projects whose own before-window holds the signature. */
export function pooledCounts(perProject: Record<string, Counts>): Counts {
  const out: Counts = { nb: 0, cb: 0, na: 0, ca: 0 };
  for (const c of Object.values(perProject)) {
    if (c.cb < 1) continue;
    out.nb += c.nb;
    out.cb += c.cb;
    out.na += c.na;
    out.ca += c.ca;
  }
  return out;
}
