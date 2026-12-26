/**
 * Scope store (design D2): `<scope-root>/attempts/<aid>.json` and
 * `<scope-root>/events/<eid>.json`, each created once and never modified, so
 * concurrent writers and git merges never conflict. Problems are derived:
 * membership = attempt `problemId`, then the merge chain.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { listJson, readRecord, writeJsonAtomic } from "./fsutil.js";
import { ID_RE, newEventId, newEventIdAfter, PROBLEM_ID_RE } from "./ids.js";
import { type Attempt, OUTCOME_RESULTS, REVIEW_DECISIONS, SCHEMA, type SimEvent, type SimEventInput } from "./types.js";

export interface ScopeData {
  root: string;
  attempts: Attempt[];
  events: SimEvent[];
  /** Files that failed to parse or validate (shown, never delivered). */
  malformed: string[];
  /**
   * Valid `sim/1` events this reader does not understand (a newer event type or
   * outcome result): kept aside, never treated as corruption (format policy, D2).
   */
  unknown: string[];
  /**
   * Reviews whose decision this reader does not know (their files are in `malformed`). They still take
   * part in "latest decision wins", so such a review after an approval withholds the attempt.
   */
  unknownReviews: Array<{ id: string; attempt: string }>;
}

export const attemptsDir = (root: string): string => path.join(root, "attempts");
export const eventsDir = (root: string): string => path.join(root, "events");

const TRUST = new Set(["agent", "web-derived", "user"]);
const CTRL = /[\u0000-\u001f\u007f]/;
const isShortString = (v: unknown, max: number): boolean => typeof v === "string" && v.length <= max && !CTRL.test(v);

function isProvenance(p: unknown): boolean {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  const o = p as Record<string, unknown>;
  if (!isShortString(o.projectName, 128)) return false;
  for (const [k, v] of Object.entries(o)) if (k !== "projectName" && v !== undefined && !isShortString(v, 128)) return false;
  return true;
}

/** The time reaches agents and pages unscreened, so it can be nothing but a time. */
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;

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
    (x.problemDescription === undefined || typeof x.problemDescription === "string") &&
    ISO_TIME.test(x.at) &&
    typeof x.what === "string" &&
    typeof x.rationale === "string" &&
    Array.isArray(x.files) &&
    x.files.every((f) => typeof f === "string") &&
    Array.isArray(x.predicted) &&
    // Unknown prediction kinds are kept (rendered pending); positions are never filtered (S5).
    x.predicted.every((p) => !!p && typeof p.kind === "string" && typeof p.value === "string") &&
    isProvenance(x.provenance) &&
    TRUST.has(x.trust) &&
    typeof x.backfilled === "boolean"
  );
}

const KNOWN_EVENT_TYPES = new Set(["manual-outcome", "revert", "review", "merge"]);

function isEvent(e: unknown): e is SimEvent {
  const x = e as SimEvent;
  if (!x || x.schema !== SCHEMA || typeof x.id !== "string" || !ID_RE.test(x.id) || !x.id.startsWith("e-")) return false;
  switch (x.type) {
    case "manual-outcome":
      return (
        typeof x.attempt === "string" &&
        Number.isInteger(x.prediction) &&
        OUTCOME_RESULTS.includes(x.result) &&
        (x.predicted === undefined || (typeof x.predicted?.kind === "string" && typeof x.predicted?.value === "string"))
      );
    case "revert":
      return typeof x.attempt === "string";
    case "review":
      return typeof x.attempt === "string" && REVIEW_DECISIONS.includes(x.decision);
    case "merge":
      return PROBLEM_ID_RE.test(x.from) && PROBLEM_ID_RE.test(x.into);
    default:
      return false;
  }
}

/** A well-formed `sim/1` event this reader cannot interpret (newer type / result value). */
function isUnknownEvent(e: unknown, file: string): boolean {
  const x = e as { schema?: unknown; id?: unknown; type?: unknown; result?: unknown };
  if (!x || x.schema !== SCHEMA || typeof x.id !== "string" || !ID_RE.test(x.id) || path.basename(file) !== `${x.id}.json`) return false;
  if (typeof x.type !== "string") return false;
  if (!KNOWN_EVENT_TYPES.has(x.type)) return true;
  return x.type === "manual-outcome" && typeof x.result === "string" && !OUTCOME_RESULTS.includes(x.result as never);
}

/** A review this reader can't interpret (0 or 1 entries). */
function unknownReview(e: unknown, file: string): ScopeData["unknownReviews"] {
  const r = e as { schema?: unknown; id?: unknown; type?: unknown; attempt?: unknown } | undefined;
  const isReview = r?.schema === SCHEMA && r.type === "review" && typeof r.attempt === "string" && path.basename(file) === `${r.id}.json`;
  return isReview ? [{ id: String(r.id), attempt: String(r.attempt) }] : [];
}

export function readScope(root: string): ScopeData {
  const out: ScopeData = { root, attempts: [], events: [], malformed: [], unknown: [], unknownReviews: [] };
  for (const f of listJson(attemptsDir(root))) {
    const a = readRecord(f);
    if (isAttempt(a) && path.basename(f) === `${a.id}.json`) out.attempts.push(a);
    else out.malformed.push(f);
  }
  for (const f of listJson(eventsDir(root))) {
    const e = readRecord(f);
    if (isEvent(e) && path.basename(f) === `${e.id}.json`) out.events.push(e);
    else if (isUnknownEvent(e, f)) out.unknown.push(f);
    else {
      out.malformed.push(f);
      out.unknownReviews.push(...unknownReview(e, f));
    }
  }
  out.attempts.sort((a, b) => cmp(a.id, b.id));
  out.events.sort((a, b) => cmp(a.id, b.id));
  return out;
}

/** Locale-independent string order (ids, ISO dates): identical on every machine. */
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `.gitignore` for the store's own temp files (a crash between write and rename leaves one). */
function ensureStoreGitignore(root: string): void {
  const f = path.join(root, ".gitignore");
  if (existsSync(f)) return;
  mkdirSync(root, { recursive: true });
  writeFileSync(f, "# SIM atomic-write temp files (a crash can leave one behind)\n.*.tmp-*\n");
}

export function writeAttempt(root: string, attempt: Attempt): string {
  const file = path.join(attemptsDir(root), `${attempt.id}.json`);
  if (existsSync(file)) throw new Error(`attempt ${attempt.id} already exists`);
  ensureStoreGitignore(root);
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

/** Id of a new review: ids are clock-based, so it must sort after every known one, whatever machine wrote that. */
function reviewId(raw: Record<string, unknown>, data: ScopeData): string {
  if (raw.decision === "decline" && data.attempts.find((x) => x.id === raw.attempt)?.trust !== "web-derived")
    throw new Error("only a web-derived attempt can be kept from agents");
  const known = [...data.events.filter((e) => e.type === "review"), ...data.unknownReviews].filter((e) => e.attempt === raw.attempt);
  return newEventIdAfter(known.reduce((max, e) => (e.id > max ? e.id : max), ""));
}

const EVENT_FIELDS: Record<string, readonly string[]> = {
  "manual-outcome": ["type", "attempt", "prediction", "result"],
  revert: ["type", "attempt"],
  review: ["type", "attempt", "decision"],
  merge: ["type", "from", "into"],
};

/**
 * Write one event. The body is built from a per-type whitelist and the system
 * fields (`schema`, `id`, `at`) are set LAST, so a caller can never choose an id,
 * a time or extra keys. A manual outcome also stores the prediction it judges.
 */
export function writeEvent(root: string, input: SimEventInput, existing?: ScopeData): SimEvent {
  const raw = (input ?? {}) as unknown as Record<string, unknown>;
  const allowed = EVENT_FIELDS[String(raw.type)];
  if (!allowed) throw new Error(`unknown event type ${String(raw.type)}`);
  const extra = Object.keys(raw).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`unknown field(s) for ${String(raw.type)}: ${extra.join(", ")}`);
  const data = existing ?? readScope(root);
  const body: Record<string, unknown> = Object.fromEntries(allowed.map((k) => [k, raw[k]]));
  if (raw.type === "manual-outcome") {
    const a = data.attempts.find((x) => x.id === raw.attempt);
    const pred = a && typeof raw.prediction === "number" ? a.predicted[raw.prediction] : undefined;
    if (pred) body.predicted = { kind: pred.kind, value: pred.value };
  }
  const id = raw.type === "review" ? reviewId(raw, data) : newEventId();
  const event = { ...body, schema: SCHEMA, id, at: new Date().toISOString() } as unknown as SimEvent;
  if (!isEvent(event)) throw new Error(`invalid ${String(raw.type)} event`);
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
  const file = path.join(eventsDir(root), `${event.id}.json`);
  if (existsSync(file)) throw new Error(`event ${event.id} already exists`);
  ensureStoreGitignore(root);
  writeJsonAtomic(file, event);
  return event;
}
