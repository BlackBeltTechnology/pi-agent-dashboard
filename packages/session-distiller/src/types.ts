/**
 * Shared types for the session-knowledge distiller.
 * Schema derived from pi session JSONL (see design.md → "Context").
 */

// --- Raw session events (one per JSONL line) ---

export interface RawMessage {
  role: "user" | "assistant" | "toolResult";
  content?: unknown; // string | ContentBlock[]
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
}

export interface RawEvent {
  type: string; // session | model_change | session_info | custom | message | ...
  id?: string;
  parentId?: string | null;
  timestamp?: string;
  // session header
  cwd?: string;
  version?: number;
  // model_change
  provider?: string;
  modelId?: string;
  // session_info
  name?: string;
  // custom
  customType?: string;
  data?: unknown;
  // message
  message?: RawMessage;
}

export interface ReadResult {
  events: RawEvent[];
  malformed: number;
}

// --- Normalized trajectory model ---

export interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface ToolResult {
  toolCallId: string;
  toolName?: string;
  text: string;
  /**
   * Optional KEY: omitted when the raw result carries no `isError`, so absence is
   * distinguishable from `false` (`'isError' in result`). Absent = unknown exit
   * status, never success. See change: add-session-step-table.
   */
  isError?: boolean;
  timestamp?: string;
}

export interface Turn {
  role: "user" | "assistant" | "toolResult";
  timestamp?: string;
  text?: string;
  thinking?: string;
  toolCalls: ToolCall[];
  toolResults: ToolResult[];
  /** session_info.name in effect at this turn (drives name-change segmentation) */
  name?: string;
  /** model in effect at this turn (honours mid-session `model_change`). */
  model?: string;
}

/** A call paired to its result (result undefined => unpaired). */
export interface ToolPair {
  call: ToolCall;
  result?: ToolResult;
  /**
   * True when the pairing is not trustworthy: >1 result claims this call's id, or >1
   * call carries the id. `pairToolCalls` is a Map (last-write-wins), so the paired
   * `result` may belong to an unrelated call. See change: add-session-step-table.
   */
  ambiguous?: true;
}

export interface Trajectory {
  sessionId: string;
  cwd: string;
  startedAt: string;
  model?: string;
  name?: string;
  turns: Turn[];
  pairs: ToolPair[];
}

// --- Episodes (segmented tasks within a trajectory) ---

export interface Episode {
  sessionId: string;
  index: number;
  name?: string;
  userPrompt?: string;
  startedAt?: string;
  turns: Turn[];
}

// --- Extracted signal candidates ---

export type SignalClass =
  | "fault"
  | "ask_user_decision"
  | "user_correction"
  | "procedure"
  | "documentation";

export interface CandidateBase {
  signal: SignalClass;
  sessionId: string;
  model?: string;
  /** signature for cross-session clustering */
  signature: string;
  /** whether the span ended in a verified-good state */
  verified: boolean;
}

export interface FaultCandidate extends CandidateBase {
  signal: "fault";
  wrongCall: ToolCall;
  error: string;
  fixCall: ToolCall;
}

export interface DecisionCandidate extends CandidateBase {
  signal: "ask_user_decision";
  question: string;
  answer: string;
}

export interface CorrectionCandidate extends CandidateBase {
  signal: "user_correction";
  correction: string;
  precededBy?: string;
  /** correction establishes a reusable rule => also patch AGENTS.md */
  rule: boolean;
}

export interface ProcedureCandidate extends CandidateBase {
  signal: "procedure";
  toolSequence: string[];
  userPrompt?: string;
}

export interface DocumentationCandidate extends CandidateBase {
  signal: "documentation";
  summary: string;
}

export type Candidate =
  | FaultCandidate
  | DecisionCandidate
  | CorrectionCandidate
  | ProcedureCandidate
  | DocumentationCandidate;

// --- Step table (add-session-step-table) ---
// Derived features + labels only. Rows never carry transcript text (see steptable-guard).

/**
 * ONE monotonic version for the step-table field set AND derivation logic (design 6.6): bump it when
 * either changes. Carried on every row as `featureSchemaVersion` and folded into `extractorVersion`.
 */
export const FEATURE_SCHEMA_VERSION = 2;

export type KbBeforeGrep = "kb-first" | "grep-first" | "n/a";
export type DoctrineEra = "pre-pipefail-fix" | "post-pipefail-fix";
export type ContextEra = "pre-context-manager" | "post-context-manager";
export type LabelSource = "direct" | "log-reread" | "behavioural" | "none";
export type TestVerdict = "red" | "green" | "unobservable";
export type PipeShape = "none" | "tee" | "grep" | "tail" | "head" | "other";
export type EpisodeOutcome = "red-green" | "red-only" | "green-only" | "unobservable" | "no-signal";

/** One row per tool call. Field ORDER is the serialization order (STEP_FIELDS). */
export interface StepRow {
  sessionId: string;
  episodeIndex: number;
  stepIndex: number;
  featureSchemaVersion: number;
  tool: string;
  argKind: string;
  pathKey: string | null;
  stepsSinceEpisodeStart: number;
  priorErrorsInEpisode: number;
  repeatPathReadCount: number;
  kbBeforeGrep: KbBeforeGrep;
  thinkingChars: number;
  isTestInvocation: boolean;
  /** null when unpaired / ambiguous / the result carried no `isError` key. */
  is_error: boolean | null;
  unpaired: boolean;
  /** Key presence of `isError` on the paired result (not its value). */
  errorFieldPresent: boolean;
  /** false iff a test verdict was destroyed (neither exit status nor summary readable). */
  verdictObservable: boolean;
  /** Effective verdict of a test invocation; null for non-test steps. */
  testVerdict: TestVerdict | null;
  pipeShape: PipeShape | null;
  labelSource: LabelSource;
  model: string;
  startedAt: string;
  project: string;
  harnessArm: string | null;
  doctrineEra: DoctrineEra;
  contextEra: ContextEra;
  extractorVersion: string;
}

export interface EpisodeRow {
  sessionId: string;
  episodeIndex: number;
  featureSchemaVersion: number;
  outcome: EpisodeOutcome;
  labelSource: LabelSource;
  testInvocationCount: number;
  stepCount: number;
  unobservableCount: number;
  kbBeforeGrep: KbBeforeGrep;
  maxRepeatPathReadCount: number;
  model: string;
  startedAt: string;
  project: string;
  harnessArm: string | null;
  doctrineEra: DoctrineEra;
  contextEra: ContextEra;
  extractorVersion: string;
}

/** Pinned serialization order (the delta spec's field table + the documented additions). */
export const STEP_FIELDS = [
  "sessionId", "episodeIndex", "stepIndex", "featureSchemaVersion", "tool", "argKind", "pathKey",
  "stepsSinceEpisodeStart", "priorErrorsInEpisode", "repeatPathReadCount", "kbBeforeGrep", "thinkingChars",
  "isTestInvocation", "is_error", "unpaired", "errorFieldPresent", "verdictObservable", "testVerdict", "pipeShape",
  "labelSource", "model", "startedAt", "project", "harnessArm", "doctrineEra", "contextEra", "extractorVersion",
] as const satisfies readonly (keyof StepRow)[];

export const EPISODE_FIELDS = [
  "sessionId", "episodeIndex", "featureSchemaVersion", "outcome", "labelSource", "testInvocationCount", "stepCount",
  "unobservableCount", "kbBeforeGrep", "maxRepeatPathReadCount", "model", "startedAt", "project", "harnessArm",
  "doctrineEra", "contextEra", "extractorVersion",
] as const satisfies readonly (keyof EpisodeRow)[];
