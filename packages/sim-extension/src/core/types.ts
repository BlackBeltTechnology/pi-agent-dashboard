/**
 * SIM record shapes (design D2). On-disk contract `schema: "sim/1"`: every
 * record is one immutable JSON file, never modified or deleted by the system.
 * See change: add-self-improvement-memory.
 */

export const SCHEMA = "sim/1" as const;

export type Scope = "project" | "global";

export type Trust = "agent" | "web-derived" | "user";

export type Prediction =
  | { kind: "signature"; value: string }
  | { kind: "oracle"; value: string };

export const PREDICTION_KINDS: readonly string[] = ["signature", "oracle"];

export interface Provenance {
  projectName: string;
  cwdRel?: string;
  model?: string;
  provider?: string;
  piVersion?: string;
  sessionId?: string;
  headSha?: string;
  branch?: string;
}

export interface Attempt {
  schema: typeof SCHEMA;
  id: string;
  problemId: string;
  problemName: string;
  problemDescription?: string;
  at: string;
  what: string;
  files: string[];
  rationale: string;
  predicted: Prediction[];
  provenance: Provenance;
  trust: Trust;
  backfilled: boolean;
}

export type OutcomeResult = "fixed" | "reduced" | "missed" | "inconclusive";

export const OUTCOME_RESULTS: readonly OutcomeResult[] = ["fixed", "reduced", "missed", "inconclusive"];

interface EventBase {
  schema: typeof SCHEMA;
  id: string;
  at: string;
}

export type ReviewDecision = "approve" | "decline";

export const REVIEW_DECISIONS: readonly ReviewDecision[] = ["approve", "decline"];

export type SimEvent =
  | (EventBase & {
      type: "manual-outcome";
      attempt: string;
      /** Index into the attempt's `predicted[]` (positions are never filtered). */
      prediction: number;
      /** The judged prediction, so a reader can detect an index mismatch (absent in early records). */
      predicted?: { kind: string; value: string };
      result: OutcomeResult;
    })
  | (EventBase & { type: "revert"; attempt: string })
  | (EventBase & { type: "review"; attempt: string; decision: ReviewDecision })
  | (EventBase & { type: "merge"; from: string; into: string });

export type SimEventInput =
  | { type: "manual-outcome"; attempt: string; prediction: number; result: OutcomeResult }
  | { type: "revert"; attempt: string }
  | { type: "review"; attempt: string; decision: ReviewDecision }
  | { type: "merge"; from: string; into: string };

/** Machine-local automatic outcome of one prediction (design D7). */
export interface AutoOutcome {
  result: OutcomeResult | "pending";
  source: "recurrence" | "oracle";
  counts?: { nb: number; cb: number; na: number; ca: number; perProject?: Record<string, { nb: number; cb: number; na: number; ca: number }> };
  /** Oracle: session + time of the deciding run. */
  run?: { sessionFile: string; at: string; ok: boolean; command: string };
  frozenAt?: string;
}

/** `<agent-dir>/sim/state/<project-key>/outcomes/<aid>.json` */
export interface OutcomeFile {
  attempt: string;
  computedAt: string;
  predictions: AutoOutcome[];
}

/** Machine-local unlinked harness-edit draft (design D6). */
export interface Draft {
  id: string;
  path: string;
  scope: Scope;
  tool: string;
  sessionId?: string;
  at: string;
  provenance: Provenance;
}
