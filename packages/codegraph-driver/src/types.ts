/**
 * Shared result/option types for the CodeGraph driver.
 *
 * Three-way failure taxonomy (design D3): a binary that is missing is
 * `unavailable`; a binary that ran and failed is `error`. Collapsing the two
 * would make a real failure masquerade as "CodeGraph is not installed". No
 * driver function ever throws into agent context.
 */

/** A resolved, probe-validated invocation of the CodeGraph CLI. */
export interface ResolvedBinary {
  /** Executable to spawn (absolute path, or `process.execPath` for a shimmed install). */
  command: string;
  /** Arguments that precede every CLI argument (e.g. the npm shim script). */
  prefixArgs: string[];
  /** Human-readable location (the binary / shim path) for the UI. */
  path: string;
  /** Which ladder rung produced it. */
  rung: BinaryRung;
  /** Output of `codegraph version`. */
  version: string;
}

export type BinaryRung = "override" | "path" | "npm-prefix";

export interface RejectedCandidate {
  path: string;
  rung: BinaryRung;
  reason: string;
}

export type ResolveOutcome =
  | { kind: "ok"; binary: ResolvedBinary; rejected: RejectedCandidate[] }
  | { kind: "unavailable"; reason: string; installHint: string; rejected: RejectedCandidate[] };

export type ErrorCode =
  | "exit-nonzero"
  | "timeout"
  | "stalled"
  | "spawn-failed"
  | "invalid-query"
  | "malformed-output"
  | "lock-held";

export interface DriverOk<T> {
  kind: "ok";
  value: T;
}
export interface DriverUnavailable {
  kind: "unavailable";
  reason: string;
  installHint: string;
}
export interface DriverError {
  kind: "error";
  code: ErrorCode;
  reason: string;
  exitCode?: number | null;
  stderr?: string;
}
export type DriverResult<T> = DriverOk<T> | DriverUnavailable | DriverError;

export interface IndexStatus {
  initialized: boolean;
  /** `initialized` AND `index.state === "complete"` AND no rebuild running. The ONLY readiness truth. */
  ready: boolean;
  rebuildInProgress: boolean;
  /** CodeGraph's own `index.state` (e.g. "complete"); null when absent. */
  state: string | null;
  version: string | null;
  fileCount: number;
  nodeCount: number;
  edgeCount: number;
  lastIndexed: string | null;
  dbSizeBytes: number;
  pending: { added: number; modified: number; removed: number };
  /** Files changed on disk since the last index (added + modified + removed). */
  pendingTotal: number;
  languages: string[];
  worktreeMismatch: { worktreeRoot: string; indexRoot: string } | null;
}

export interface Presence {
  /** HOST-global: the full ladder resolved a validated binary. Not a PATH probe. */
  binaryResolved: boolean;
  /** PER-WORKTREE: the index is READY per `status` (not merely `.codegraph/` existing). */
  indexed: boolean;
}
