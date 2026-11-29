/**
 * Scope store (design D2): `<scope-root>/attempts/<aid>.json` and
 * `<scope-root>/events/<eid>.json`, each created once and never modified, so
 * concurrent writers and git merges never conflict. Problems are derived:
 * membership = attempt `problemId`, then the merge chain.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { ID_RE, newEventId, PROBLEM_ID_RE } from "./ids.js";
import { listJson, readJson, writeJsonAtomic } from "./fsutil.js";
import { type Attempt, OUTCOME_RESULTS, SCHEMA, type SimEvent, type SimEventInput } from "./types.js";

export interface ScopeData {
  root: string;
  attempts: Attempt[];
  events: SimEvent[];
  /** Files that failed to parse or validate (shown, never delivered). */
  malformed: string[];
}

export const attemptsDir = (root: string): string => path.join(root, "attempts");
export const eventsDir = (root: string): string => path.join(root, "events");

function isAttempt(a: unknown): a is Attempt {
  const x = a as Attempt;
  return (
    !!x &&
    x.schema === SCHEMA &&
    typeof x.id === "string" &&
    ID_RE.test(x.id) &&
    x.id.startsWith("a-") &&
    typeof x.problemId === "string" &&
    PROBLEM_ID_RE.test(x.problemId) &&
    typeof x.problemName === "string" &&
    typeof x.at === "string" &&
    typeof x.what === "string" &&
    typeof x.rationale === "string" &&
    Array.isArray(x.files) &&
    x.files.every((f) => typeof f === "string") &&
    Array.isArray(x.predicted) &&
    x.predicted.every((p) => p && (p.kind === "signature" || p.kind === "oracle") && typeof p.value === "string") &&
    !!x.provenance &&
    typeof x.provenance === "object"
  );
}

function isEvent(e: unknown): e is SimEvent {
  const x = e as SimEvent;
  if (!x || x.schema !== SCHEMA || typeof x.id !== "string" || !ID_RE.test(x.id) || !x.id.startsWith("e-")) return false;
  switch (x.type) {
    case "manual-outcome":
      return typeof x.attempt === "string" && Number.isInteger(x.prediction) && OUTCOME_RESULTS.includes(x.result);
    case "revert":
      return typeof x.attempt === "string";
    case "review":
      return typeof x.attempt === "string" && x.decision === "approve";
    case "merge":
      return PROBLEM_ID_RE.test(x.from) && PROBLEM_ID_RE.test(x.into);
    default:
      return false;
  }
}

export function readScope(root: string): ScopeData {
  const out: ScopeData = { root, attempts: [], events: [], malformed: [] };
  for (const f of listJson(attemptsDir(root))) {
    const a = readJson<unknown>(f);
    if (isAttempt(a) && path.basename(f) === `${a.id}.json`) out.attempts.push(a);
    else out.malformed.push(f);
  }
  for (const f of listJson(eventsDir(root))) {
    const e = readJson<unknown>(f);
    if (isEvent(e) && path.basename(f) === `${e.id}.json`) out.events.push(e);
    else out.malformed.push(f);
  }
  out.attempts.sort((a, b) => a.id.localeCompare(b.id));
  out.events.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}

export function writeAttempt(root: string, attempt: Attempt): string {
  const file = path.join(attemptsDir(root), `${attempt.id}.json`);
  if (existsSync(file)) throw new Error(`attempt ${attempt.id} already exists`);
  writeJsonAtomic(file, attempt);
  return file;
}

// ── merge resolution ───────────────────────────────────────────────────────

/** For each `from`, only its merge event with the greatest id counts. */
export function mergeEdges(events: readonly SimEvent[]): Map<string, string> {
  const best = new Map<string, { id: string; into: string }>();
  for (const e of events) {
    if (e.type !== "merge") continue;
    const cur = best.get(e.from);
    if (!cur || e.id > cur.id) best.set(e.from, { id: e.id, into: e.into });
  }
  return new Map([...best].map(([from, v]) => [from, v.into]));
}

/** Follow edges to a root; a cycle resolves to its smallest id. Deterministic. */
export function resolveProblemId(id: string, edges: ReadonlyMap<string, string>): string {
  const seen: string[] = [];
  const index = new Map<string, number>();
  let cur = id;
  for (;;) {
    if (index.has(cur)) {
      const cycle = seen.slice(index.get(cur));
      return cycle.reduce((m, x) => (x < m ? x : m));
    }
    index.set(cur, seen.length);
    seen.push(cur);
    const next = edges.get(cur);
    if (next === undefined) return cur;
    cur = next;
  }
}

export function writeEvent(root: string, input: SimEventInput, existing?: ScopeData): SimEvent {
  const event = { schema: SCHEMA, id: newEventId(), at: new Date().toISOString(), ...input } as SimEvent;
  if (!isEvent(event)) throw new Error(`invalid ${input.type} event`);
  const data = existing ?? readScope(root);
  if (event.type === "merge") {
    if (event.from === event.into) throw new Error("cannot merge a problem into itself");
    const edges = mergeEdges(data.events);
    edges.set(event.from, event.into);
    // Refuse a merge that would create a cycle: following `into` must not reach `from`.
    let cur: string | undefined = event.into;
    const seen = new Set<string>();
    while (cur !== undefined && !seen.has(cur)) {
      if (cur === event.from) throw new Error(`merge ${event.from} → ${event.into} would create a cycle`);
      seen.add(cur);
      cur = edges.get(cur);
    }
  } else if (!data.attempts.some((a) => a.id === event.attempt)) {
    throw new Error(`unknown attempt ${event.attempt}`);
  } else if (event.type === "manual-outcome") {
    const a = data.attempts.find((x) => x.id === event.attempt);
    if (!a || event.prediction < 0 || event.prediction >= a.predicted.length)
      throw new Error(`attempt ${event.attempt} has no prediction ${event.prediction}`);
  }
  writeJsonAtomic(path.join(eventsDir(root), `${event.id}.json`), event);
  return event;
}
