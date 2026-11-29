/** Wire types of the `/api/sim/*` routes (server ↔ client). See change: add-self-improvement-memory. */

export type SimScope = "project" | "global";
export type OutcomeResult = "fixed" | "reduced" | "missed" | "inconclusive";

export interface SimPrediction {
  kind: "signature" | "oracle";
  value: string;
  result: OutcomeResult | "pending";
  /** manual | recurrence | oracle | none */
  source: string;
  /** Automatic outcomes are machine-local evidence. */
  localEvidence: boolean;
  counts?: { nb: number; cb: number; na: number; ca: number };
  run?: { sessionFile: string; at: string; ok: boolean; command: string };
  /** The automatic result kept underneath a manual override. */
  autoResult?: OutcomeResult | "pending";
}

export interface SimAttempt {
  id: string;
  problemId: string;
  at: string;
  what: string;
  rationale: string;
  files: string[];
  trust: "agent" | "web-derived" | "user";
  status: "pending" | "observed" | "reverted";
  reviewed: boolean;
  deliverable: boolean;
  withheldReason?: string;
  provenance: { projectName: string; model?: string; provider?: string; branch?: string; headSha?: string };
  predictions: SimPrediction[];
}

export interface SimProblemSummary {
  id: string;
  name: string;
  description?: string;
  withheld: boolean;
  attempts: number;
  pending: number;
  hitRate: number | null;
  latestAt: string;
  latestOutcome: string;
}

export interface SimProblemDetail extends SimProblemSummary {
  timeline: SimAttempt[];
}

export interface SimDraft {
  id: string;
  path: string;
  scope: SimScope;
  tool: string;
  at: string;
  model?: string;
}

export interface SimObserverStatus {
  running: boolean;
  progress?: { phase: string; done: number; total: number };
  lastRun?: { at: string; changed: number; sessions: number; filesRead: number; durationMs: number; error?: string };
}

export interface SimProblemsResponse {
  scope: SimScope;
  problems: SimProblemSummary[];
  /** Attempts waiting for an outcome. */
  pendingQueue: Array<{ attempt: string; problemId: string; at: string; what: string }>;
  /** Attempts withheld from delivery (content screen / unreviewed web-derived). */
  withheldQueue: Array<{ attempt: string; problemId: string; at: string; reason: string; trust: string }>;
  summary: { problems: number; pending: number; unlinked: number };
  /** Record files this server could not read (malformed / hand-broken). */
  unreadable?: number;
  observer: SimObserverStatus;
}

export interface SimGlobalConfig {
  /** The user's own global globs (defaults are in `defaults`). */
  harnessGlobs: string[];
  defaults?: string[];
  deliveryBudget: number;
  windowN: number;
  autoObserve: boolean;
  webTools: string[];
  invalid: Array<{ glob: string; reason: string }>;
}

export interface SimProjectConfig {
  harnessGlobs: string[];
  invalid: Array<{ glob: string; reason: string }>;
  defaults: string[];
}
