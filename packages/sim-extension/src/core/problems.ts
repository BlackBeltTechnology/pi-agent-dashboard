/**
 * Read model (design D2 "Derived at read"): problems with their attempts,
 * effective outcomes, status, deliverability (read-time screen D8) and hit rate.
 */
import path from "node:path";
import { listJson, readJson } from "./fsutil.js";
import { FIELD_CAPS, type ScreenContext, screenFields } from "./screen.js";
import { cmp, mergeEdges, resolveProblemId, type ScopeData } from "./store.js";
import { type Attempt, type AutoOutcome, type OutcomeFile, type OutcomeResult, PREDICTION_KINDS, type ReviewDecision } from "./types.js";

export interface EffectiveOutcome {
  result: OutcomeResult | "pending";
  source: "manual" | "recurrence" | "oracle" | "none";
  auto?: AutoOutcome;
  manual?: { result: OutcomeResult; at: string; event: string };
}

export type AttemptStatus = "pending" | "observed" | "reverted";

/** Why an attempt is withheld; only `screen` hides its text from the user. */
export type WithheldKind = "screen" | "unreviewed" | "declined";

export interface AttemptView {
  attempt: Attempt;
  resolvedProblemId: string;
  status: AttemptStatus;
  outcomes: EffectiveOutcome[];
  /** The latest review decision is an approval. */
  reviewed: boolean;
  deliverable: boolean;
  withheldReason?: string;
  withheldKind?: WithheldKind;
}

export interface ProblemView {
  id: string;
  /** Header from the earliest deliverable attempt; undefined when withheld whole. */
  name?: string;
  description?: string;
  attempts: AttemptView[];
  /** No deliverable attempt: name/description must not reach a model. */
  withheld: boolean;
  latestAt: string;
  hitRate: number | null;
}

export type OutcomeLookup = (attemptId: string) => OutcomeFile | undefined;

/** Outcome cache dir → lookup (missing files → undefined). */
export function outcomeDirLookup(dirs: readonly string[]): OutcomeLookup {
  return (aid) => {
    for (const d of dirs) {
      const f = readJson<OutcomeFile>(path.join(d, `${aid}.json`));
      if (f) return f;
    }
    return undefined;
  };
}

export function listOutcomeFiles(dir: string): string[] {
  return listJson(dir);
}

/** Field caps (checked BEFORE any regex — keeps the read-time screen linear). */
export function capsViolation(a: Pick<Attempt, "problemName" | "problemDescription" | "what" | "rationale" | "files" | "predicted">): string | null {
  if (a.problemName.length > FIELD_CAPS.name) return "problem name too long";
  for (const [k, v] of [["problemDescription", a.problemDescription], ["what", a.what], ["rationale", a.rationale]] as const)
    if (v !== undefined && v.length > FIELD_CAPS.text) return `${k} too long`;
  if (a.files.length > FIELD_CAPS.files || a.files.some((f) => f.length > FIELD_CAPS.file)) return "files too long";
  if (a.predicted.length > FIELD_CAPS.predictions || a.predicted.some((p) => p.value.length > FIELD_CAPS.prediction)) return "predictions too long";
  return null;
}

export function screenAttempt(a: Attempt, ctx: ScreenContext): { ok: true } | { ok: false; reason: string } {
  const cap = capsViolation(a);
  if (cap) return { ok: false, reason: cap };
  return screenFields(
    [
      ["problemName", a.problemName],
      ["problemDescription", a.problemDescription],
      ["what", a.what],
      ["rationale", a.rationale],
      ...a.files.map((f, i): [string, string] => [`files[${i}]`, f]),
      ...a.predicted.map((p, i): [string, string] => [`predicted[${i}]`, p.value]),
      // Rendered into the steer → screened like the content fields.
      ["provenance.model", a.provenance.model],
      ["provenance.provider", a.provenance.provider],
      ["provenance.projectName", a.provenance.projectName],
      ["provenance.branch", a.provenance.branch],
      ["provenance.headSha", a.provenance.headSha],
      ["provenance.cwdRel", a.provenance.cwdRel],
    ],
    ctx,
  );
}

/** Hit rate = fixed / (fixed + reduced + missed) over non-reverted, non-backfilled attempts. */
export function hitRate(attempts: readonly AttemptView[]): number | null {
  let fixed = 0;
  let total = 0;
  for (const a of attempts) {
    if (a.status === "reverted" || a.attempt.backfilled) continue;
    for (const o of a.outcomes) {
      if (o.result === "fixed") fixed++;
      if (o.result === "fixed" || o.result === "reduced" || o.result === "missed") total++;
    }
  }
  return total === 0 ? null : fixed / total;
}

/** Why `a` is withheld, or undefined. A failed screen wins over every review decision. */
function withheldOf(
  a: Attempt,
  screened: { ok: true } | { ok: false; reason: string },
  decision: ReviewDecision | null | undefined,
): Pick<AttemptView, "withheldKind" | "withheldReason"> | undefined {
  if (!screened.ok) return { withheldKind: "screen", withheldReason: screened.reason };
  if (a.trust !== "web-derived" || decision === "approve") return undefined;
  if (decision === "decline") return { withheldKind: "declined", withheldReason: "kept from agents by the user" };
  return { withheldKind: "unreviewed", withheldReason: "unreviewed web-derived content" };
}

export function deriveProblems(data: ScopeData, opts: { screen: ScreenContext; outcomes?: OutcomeLookup }): ProblemView[] {
  const edges = mergeEdges(data.events);
  const reverted = new Set<string>();
  /** Latest review per attempt (greatest event id); an unknown decision is `null`. */
  const reviews = new Map<string, { id: string; decision: ReviewDecision | null }>();
  const review = (attempt: string, id: string, decision: ReviewDecision | null) => {
    const cur = reviews.get(attempt);
    if (!cur || id > cur.id) reviews.set(attempt, { id, decision });
  };
  for (const r of data.unknownReviews) review(r.attempt, r.id, null);
  const manual = new Map<string, { result: OutcomeResult; at: string; event: string }>();
  const byId = new Map(data.attempts.map((a) => [a.id, a]));
  for (const e of data.events) {
    if (e.type === "revert") reverted.add(e.attempt);
    else if (e.type === "review") review(e.attempt, e.id, e.decision);
    else if (e.type === "manual-outcome") {
      // An event naming a different prediction than the attempt holds at that index is ignored (S5).
      const target = byId.get(e.attempt)?.predicted[e.prediction];
      if (e.predicted && (!target || target.kind !== e.predicted.kind || target.value !== e.predicted.value)) continue;
      const k = `${e.attempt}#${e.prediction}`;
      const cur = manual.get(k);
      if (!cur || e.id > cur.event) manual.set(k, { result: e.result, at: e.at, event: e.id });
    }
  }
  const groups = new Map<string, AttemptView[]>();
  for (const a of data.attempts) {
    const auto = opts.outcomes?.(a.id);
    const outcomes: EffectiveOutcome[] = a.predicted.map((p, i) => {
      if (!PREDICTION_KINDS.includes(p.kind)) return { result: "pending", source: "none" };
      const m = manual.get(`${a.id}#${i}`);
      const au = auto?.predictions?.[i];
      if (m) return { result: m.result, source: "manual", manual: m, ...(au ? { auto: au } : {}) };
      if (au && au.result !== "pending") return { result: au.result, source: au.source, auto: au };
      return { result: "pending", source: "none", ...(au ? { auto: au } : {}) };
    });
    const status: AttemptStatus = reverted.has(a.id)
      ? "reverted"
      : outcomes.every((o) => o.result !== "pending")
        ? "observed"
        : "pending";
    const s = screenAttempt(a, opts.screen);
    const decision = reviews.get(a.id)?.decision;
    const isReviewed = decision === "approve";
    const withheld = withheldOf(a, s, decision);
    const view: AttemptView = {
      attempt: a,
      resolvedProblemId: resolveProblemId(a.problemId, edges),
      status,
      outcomes,
      reviewed: isReviewed,
      deliverable: !withheld,
      ...withheld,
    };
    const list = groups.get(view.resolvedProblemId) ?? [];
    list.push(view);
    groups.set(view.resolvedProblemId, list);
  }
  const problems: ProblemView[] = [];
  for (const [id, attempts] of groups) {
    attempts.sort((x, y) => cmp(x.attempt.at, y.attempt.at) || cmp(x.attempt.id, y.attempt.id));
    const deliverable = attempts.filter((a) => a.deliverable);
    const header = deliverable.find((a) => a.attempt.problemId === id) ?? deliverable[0];
    problems.push({
      id,
      name: header?.attempt.problemName,
      description: header?.attempt.problemDescription,
      attempts,
      withheld: !header,
      latestAt: attempts[attempts.length - 1].attempt.at,
      hitRate: hitRate(attempts),
    });
  }
  problems.sort((a, b) => cmp(b.latestAt, a.latestAt) || cmp(a.id, b.id));
  return problems;
}
