/** Wire types of the `/api/sim/*` routes (server ↔ client). See change: add-self-improvement-memory. */

export type SimScope = "project" | "global";
export type OutcomeResult = "fixed" | "reduced" | "missed" | "inconclusive";
export type WithheldKind = "screen" | "unreviewed" | "declined";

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
  /** The newest agent session of this checkout for this prediction, while it has something to say. */
  agent?: SimAgent;
}

export type SimAgentKind = "check" | "fix";
export type SimVerdict = "fixed" | "reduced" | "missed" | "inconclusive" | "outdated";
/** Why an agent session ended (stored in `end.json`). */
export type SimAgentEndReason =
  | "settled"
  | "session-ended"
  | "answered"
  | "start-failed"
  | "no-session"
  | "no-extension"
  | "tool-removed"
  | "not-connected"
  | "restart";

export interface SimAgent {
  job: string;
  kind: SimAgentKind;
  /** `suggested` waits for the user; `stopped` = the run is over and left nothing. */
  phase: "running" | "suggested" | "stopped";
  sessionId?: string;
  reason?: SimAgentEndReason;
  suggestion?: { verdict: SimVerdict; reason: string; next?: string };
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
  /** Why it is withheld; `screen` also hides its text. */
  withheldKind?: WithheldKind;
  /** The stored content is exactly what this computer recorded; otherwise an agent start needs confirmation. */
  recordedHere: boolean;
  /** Hash of the content shown here; sent back to confirm it. */
  contentHash: string;
  /** Parts of the content shown when it is confirmed: the note's own problem text and the folder an agent starts in. */
  problemName: string;
  problemDescription?: string;
  startsIn?: string;
  provenance: { projectName: string; model?: string; provider?: string; branch?: string; headSha?: string };
  predictions: SimPrediction[];
}

/** "Needs you", "Did these work?", "Finished". */
export type ProblemGroup = "needs" | "waiting" | "finished";
export type ProblemState = "undecided" | "missed" | "pending" | "checked" | "declined" | "hidden" | "undone";

export interface SimProblemSummary {
  id: string;
  /** Absent when every attempt fails the content screen; then `hiddenReason` says why. */
  name?: string;
  description?: string;
  hiddenReason?: string;
  group: ProblemGroup;
  state: ProblemState;
  /** Predictions of the current attempt: with a result / all, and the least favourable result. */
  checked: number;
  total: number;
  result?: OutcomeResult;
  withheld: boolean;
  attempts: number;
  pending: number;
  hitRate: number | null;
  latestAt: string;
  latestOutcome: string;
}

export interface SimProblemDetail extends SimProblemSummary {
  /** The attempt to show in full: the latest one that was not undone, or the latest. */
  current: string;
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
  /** Problems that need the user plus unlinked edits. */
  needsYou: number;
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
