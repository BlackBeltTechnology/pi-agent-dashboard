/**
 * Episode outcome labels + behavioural inference of destroyed test verdicts
 * (add-session-step-table, design Decisions 4-6, tasks 4 and 11b).
 *
 * The inference is ONE-DIRECTIONAL: it may assign `red`, never `green`. It is fitted per
 * log-availability stratum (a structurally unavailable feature is never a 0), calibrated on an
 * inner TEMPORAL split, scored on an outer temporal split, and emitted per (stratum x era) cell
 * only when the Wilson 95% half-width of the cell's outer precision is < 0.15.
 */
import type { DoctrineEra, EpisodeOutcome, LabelSource, TestVerdict } from "./types.js";

export const WILSON_Z = 1.96;
export const WILSON_MAX_HALF_WIDTH = 0.15;
/** Held-out precision the threshold is calibrated to. */
export const TARGET_PRECISION = 0.9;
/** Falsification rule (11b.4c): the post-fix era must still show at least this readLog lift. */
export const MIN_READLOG_LIFT = 2;
const OUTER_FOLDS = 5;
const INNER_FIT_FRACTION = 0.6;
const MIN_INNER_PREDICTIONS = 3;

// ---------------------------------------------------------------------------
// Episode outcome
// ---------------------------------------------------------------------------

export interface InvocationVerdict {
  verdict: TestVerdict;
  source: LabelSource;
}

const TRUST_ORDER: LabelSource[] = ["direct", "log-reread", "behavioural"]; // later = weaker

/**
 * Ordering-sensitive outcome. `red-green` = a red followed (later) by a green. A destroyed
 * (`unobservable`) invocation among otherwise one-sided evidence makes the episode
 * `unobservable`: absence of failure output is never evidence of success, and a destroyed run
 * could have flipped `red-only`/`green-only` into `red-green`.
 */
export function episodeOutcome(vs: InvocationVerdict[]): { outcome: EpisodeOutcome; source: LabelSource } {
  if (vs.length === 0) return { outcome: "no-signal", source: "none" };
  const observed = vs.filter((v) => v.verdict !== "unobservable");
  const anyDestroyed = observed.length < vs.length;
  let firstRed = -1;
  let redGreen = false;
  let anyRed = false;
  observed.forEach((v, i) => {
    if (v.verdict === "red") {
      anyRed = true;
      if (firstRed < 0) firstRed = i;
    } else if (firstRed >= 0) redGreen = true;
  });
  let outcome: EpisodeOutcome;
  if (observed.length === 0) outcome = "unobservable";
  else if (redGreen) outcome = "red-green";
  else if (anyDestroyed) outcome = "unobservable";
  else outcome = anyRed ? "red-only" : "green-only";
  if (outcome === "unobservable") return { outcome, source: "none" };
  let weakest = 0;
  for (const v of observed) weakest = Math.max(weakest, TRUST_ORDER.indexOf(v.source));
  return { outcome, source: TRUST_ORDER[weakest] };
}

// ---------------------------------------------------------------------------
// Wilson interval + cell decision
// ---------------------------------------------------------------------------

/** Half-width of the Wilson score interval of p̂ = successes / n. n = 0 => Infinity. */
export function wilsonHalfWidth(successes: number, n: number, z = WILSON_Z): number {
  if (n <= 0) return Number.POSITIVE_INFINITY;
  const p = successes / n;
  const z2 = z * z;
  return (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

/** Compare the UNROUNDED half-width against 0.15 (a 3 dp rounding of 0.1496 would suppress 9/9). */
export function cellEmits(tp: number, n: number): boolean {
  return n > 0 && wilsonHalfWidth(tp, n) < WILSON_MAX_HALF_WIDTH;
}

// ---------------------------------------------------------------------------
// Facts, rules, cross-validation
// ---------------------------------------------------------------------------

export type Stratum = "log" | "nolog";

/** One test invocation, reduced to numbers/enums. `feature`: log => readLog, nolog => rerun. */
export interface InvocationFact {
  sessionId: string;
  startedAt: string;
  stepIndex: number;
  episodeIndex: number;
  era: DoctrineEra;
  stratum: Stratum;
  feature: boolean;
  direct: "red" | "green" | null;
  recovered: "red" | "green" | null; // log-reread
}

export const factKey = (f: Pick<InvocationFact, "sessionId" | "stepIndex">): string => `${f.sessionId}#${f.stepIndex}`;
export const cellKey = (stratum: Stratum, era: DoctrineEra): string => `${stratum}|${era}`;

function byTime(a: InvocationFact, b: InvocationFact): number {
  const t = Date.parse(a.startedAt) - Date.parse(b.startedAt);
  if (t !== 0 && !Number.isNaN(t)) return t;
  if (a.sessionId !== b.sessionId) return a.sessionId < b.sessionId ? -1 : 1;
  return a.stepIndex - b.stepIndex;
}

export interface Rule {
  active: boolean;
  /** P(red | feature) on the calibration fit (reported, not a free parameter). */
  score: number | null;
}

/**
 * Cut a time-ordered row list at `fraction` of its SESSIONS (not rows): a session never straddles a
 * split, so no session is in both folds (task 11b.3) and one long session cannot be its own held-out set.
 */
export function cutBySession<T extends { sessionId: string }>(rows: T[], fraction: number): [T[], T[]] {
  const order: string[] = [];
  for (const r of rows) if (order[order.length - 1] !== r.sessionId && !order.includes(r.sessionId)) order.push(r.sessionId);
  const head = new Set(order.slice(0, Math.floor(order.length * fraction)));
  return [rows.filter((r) => head.has(r.sessionId)), rows.filter((r) => !head.has(r.sessionId))];
}

/** Calibrate on an inner temporal split: fit on the first 60% of sessions, validate on the rest. */
export function calibrateRule(labeled: InvocationFact[], stratum: Stratum): Rule {
  const rows = labeled.filter((f) => f.stratum === stratum).sort(byTime);
  const [fitRows, valRows] = cutBySession(rows, INNER_FIT_FRACTION);
  const fit = fitRows.filter((f) => f.feature);
  const val = valRows.filter((f) => f.feature);
  if (fit.length === 0) return { active: false, score: null };
  const score = fit.filter((f) => f.direct === "red").length / fit.length;
  const tp = val.filter((f) => f.direct === "red").length;
  const active = val.length >= MIN_INNER_PREDICTIONS && tp / val.length >= TARGET_PRECISION;
  return { active, score };
}

export interface CellCounts {
  tp: number;
  fp: number;
  fn: number;
}

/** Nested forward-chaining CV: outer test fold i is scored by a rule calibrated on folds < i only. */
export function crossValidate(labeledIn: InvocationFact[], folds = OUTER_FOLDS): Map<string, CellCounts> {
  const labeled = [...labeledIn].sort(byTime);
  const cells = new Map<string, CellCounts>();
  const get = (k: string) => {
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { tp: 0, fp: 0, fn: 0 }));
    return c;
  };
  // Forward-chaining over SESSIONS: fold i is scored by a rule calibrated on the sessions before it.
  const sessions: string[] = [];
  for (const r of labeled) if (!sessions.includes(r.sessionId)) sessions.push(r.sessionId);
  const n = sessions.length;
  const fold = (lo: number, hi: number): InvocationFact[] => {
    const ids = new Set(sessions.slice(lo, hi));
    return labeled.filter((r) => ids.has(r.sessionId));
  };
  for (let i = 1; i < folds; i++) {
    const cut = Math.floor((i * n) / folds);
    const train = fold(0, cut);
    const test = fold(cut, Math.floor(((i + 1) * n) / folds));
    if (train.length < 2 * MIN_INNER_PREDICTIONS) continue;
    const rules: Record<Stratum, Rule> = { log: calibrateRule(train, "log"), nolog: calibrateRule(train, "nolog") };
    for (const f of test) {
      const c = get(cellKey(f.stratum, f.era));
      const predicted = rules[f.stratum].active && f.feature;
      if (predicted && f.direct === "red") c.tp++;
      else if (predicted) c.fp++;
      else if (f.direct === "red") c.fn++;
    }
  }
  return cells;
}

export interface Lift {
  era: DoctrineEra;
  nRed: number;
  nGreen: number;
  pRed: number | null;
  pGreen: number | null;
  /** P(f|red) / P(f|green); null when undefined, Infinity when P(f|green)=0 and P(f|red)>0 */
  lift: number | null;
}

export function liftsByEra(labeled: InvocationFact[], stratum: Stratum): Lift[] {
  return (["pre-pipefail-fix", "post-pipefail-fix"] as DoctrineEra[]).map((era) => {
    const rows = labeled.filter((f) => f.stratum === stratum && f.era === era);
    const red = rows.filter((f) => f.direct === "red");
    const green = rows.filter((f) => f.direct === "green");
    const pRed = red.length ? red.filter((f) => f.feature).length / red.length : null;
    const pGreen = green.length ? green.filter((f) => f.feature).length / green.length : null;
    let lift: number | null = null;
    if (pRed !== null && pGreen !== null) lift = pGreen > 0 ? pRed / pGreen : pRed > 0 ? Number.POSITIVE_INFINITY : null;
    return { era, nRed: red.length, nGreen: green.length, pRed, pGreen, lift };
  });
}

/**
 * Decided in advance (11b.4c): `readLog` is dropped unless the lift survives in the post-fix era,
 * where the recipe no longer mandates tee-then-re-read. Undefined post-fix lift => not established.
 */
export function readLogFalsified(lifts: Lift[]): boolean {
  const post = lifts.find((l) => l.era === "post-pipefail-fix");
  return !post || post.lift === null || post.lift < MIN_READLOG_LIFT;
}

export interface CellReport {
  stratum: Stratum;
  era: DoctrineEra;
  n: number; // behavioural `red` predictions on the outer split (TP + FP)
  tp: number;
  fn: number;
  precision: number | null;
  halfWidth: number | null;
  emits: boolean;
}

export interface StratumReport {
  stratum: Stratum;
  labeled: number;
  destroyed: number;
  rule: Rule;
  emitted: number;
}

export interface InferenceResult {
  /** keys (`factKey`) of destroyed invocations labelled behavioural `red` */
  predictions: Set<string>;
  cells: CellReport[];
  strata: StratumReport[];
  lifts: Lift[];
  readLogDropped: boolean;
  labeledCount: number;
}

const ERAS: DoctrineEra[] = ["pre-pipefail-fix", "post-pipefail-fix"];
const STRATA: Stratum[] = ["log", "nolog"];

/** Decide which destroyed invocations receive behavioural `red`. Pure; never produces green. */
export function behaviouralPredictions(
  destroyed: InvocationFact[],
  rules: Record<Stratum, Rule>,
  cells: CellReport[],
  readLogDropped: boolean,
): Set<string> {
  const emitting = new Set(cells.filter((c) => c.emits).map((c) => cellKey(c.stratum, c.era)));
  const out = new Set<string>();
  for (const f of destroyed) {
    if (f.direct !== null || f.recovered !== null) continue; // direct / log-reread always win
    if (f.stratum === "log" && readLogDropped) continue;
    if (!rules[f.stratum].active || !f.feature) continue;
    if (!emitting.has(cellKey(f.stratum, f.era))) continue;
    out.add(factKey(f));
  }
  return out;
}

export function infer(facts: InvocationFact[]): InferenceResult {
  const labeled = facts.filter((f) => f.direct !== null);
  const counts = crossValidate(labeled);
  const cells: CellReport[] = [];
  for (const stratum of STRATA) {
    for (const era of ERAS) {
      const c = counts.get(cellKey(stratum, era)) ?? { tp: 0, fp: 0, fn: 0 };
      const n = c.tp + c.fp;
      cells.push({
        stratum,
        era,
        n,
        tp: c.tp,
        fn: c.fn,
        precision: n > 0 ? c.tp / n : null,
        halfWidth: n > 0 ? wilsonHalfWidth(c.tp, n) : null,
        emits: cellEmits(c.tp, n),
      });
    }
  }
  const rules: Record<Stratum, Rule> = { log: calibrateRule(labeled, "log"), nolog: calibrateRule(labeled, "nolog") };
  const lifts = liftsByEra(labeled, "log");
  const readLogDropped = readLogFalsified(lifts);
  const destroyed = facts.filter((f) => f.direct === null && f.recovered === null);
  const predictions = behaviouralPredictions(destroyed, rules, cells, readLogDropped);
  const strata: StratumReport[] = STRATA.map((s) => ({
    stratum: s,
    labeled: labeled.filter((f) => f.stratum === s).length,
    destroyed: destroyed.filter((f) => f.stratum === s).length,
    rule: rules[s],
    emitted: destroyed.filter((f) => f.stratum === s && predictions.has(factKey(f))).length,
  }));
  return { predictions, cells, strata, lifts, readLogDropped, labeledCount: labeled.length };
}
