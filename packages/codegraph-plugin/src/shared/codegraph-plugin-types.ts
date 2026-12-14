/**
 * Wire types shared by the codegraph-plugin server routes and client.
 *
 * Two scopes, never mixed (design D8/D9): the BINARY facts are host-global (one answer for the
 * whole machine) and the INDEX facts are per-worktree. Server errors are lowercase machine codes.
 *
 * See change: add-codegraph-code-plane.
 */

/** Ladder rung that produced the binary (the driver's rungs; Electron bundling was struck). */
export type CodegraphRung = "override" | "path" | "npm-prefix";

interface CodegraphRejectedCandidate {
  path: string;
  rung: CodegraphRung;
  reason: string;
}

/** HOST-global resolution outcome. `GET /api/codegraph/binary` — identical for every cwd. */
export type CodegraphBinaryState =
  | { available: true; path: string; rung: CodegraphRung; version: string; rejected: CodegraphRejectedCandidate[] }
  | { available: false; reason: string; installHint: string; rejected: CodegraphRejectedCandidate[] };

/** `POST /api/codegraph/binary/install` success body — the re-probed state. */
export interface CodegraphInstallResponse {
  binary: CodegraphBinaryState;
}

export type CodegraphJobKind = "init" | "sync" | "index";
export type CodegraphJobStatus = "idle" | "running" | "error";

/** Per-worktree index facts (a projection of the driver's `IndexStatus`). */
export interface CodegraphIndexSummary {
  initialized: boolean;
  /** The ONLY readiness truth (state complete, no rebuild running). */
  ready: boolean;
  rebuildInProgress: boolean;
  fileCount: number;
  nodeCount: number;
  lastIndexed: string | null;
  pending: { added: number; modified: number; removed: number };
  pendingTotal: number;
  languages: string[];
}

/** `GET /api/codegraph/status?cwd=` — PER-WORKTREE. Carries no binary facts. */
export interface CodegraphStatus {
  folderMissing: boolean;
  /** `null` when the index cannot be read (no binary, no `.codegraph/`, or the status call failed — see `indexError`). */
  index: CodegraphIndexSummary | null;
  /** Machine code when `index` is null because the status call itself failed (`unavailable` = no binary). */
  indexError?: string;
  /** A job is running for this folder (init / sync / index). */
  indexing: boolean;
  jobStatus: CodegraphJobStatus;
  jobKind?: CodegraphJobKind;
  /** Machine code of the last failed job (only while `jobStatus` is `error`). */
  lastError?: string;
  /** Driver detail text of the last failed job (diagnostics). */
  lastErrorDetail?: string;
  /** `<folder>/codegraph.json` exists (any content). Absent on a missing folder. See change: codegraph-project-config-wizard. */
  hasConfig?: boolean;
  /** A LIVE CodeGraph process holds a lock in the folder's own CodeGraph directory (absent = no live holder). */
  lockHolder?: CodegraphLockHolder;
  /**
   * The latest writer failure from the shared failure record (any process), present only while it is newer than the
   * latest `success` entry and `lastIndexed`. See change: codegraph-project-config-wizard (task 6.1).
   */
  lastFailure?: CodegraphLastFailure;
}

/** One recorded writer failure: operation, driver code, exit code and the last stderr lines. */
export interface CodegraphLastFailure {
  /** ISO timestamp. */
  at: string;
  /** `init` | `index` | `sync` | `heal`. */
  op?: string;
  code?: string;
  exitCode?: number | null;
  stderr?: string;
  reason?: string;
}

/** A live lock holder. `long-lived` = an MCP server owns the index (never waited on); `short-lived` = an indexing run. */
export interface CodegraphLockHolder {
  pid?: number;
  kind: "short-lived" | "long-lived";
}

/** `POST /api/codegraph/{init,sync,index}?cwd=` → 202. */
export interface CodegraphJobAck {
  status: "running";
  jobId: string;
  kind: CodegraphJobKind;
  /** `POST init` after a config save during a running job: queued as the single follow-up, not coalesced. */
  queued?: boolean;
}

// ── Project config (codegraph.json) — change: codegraph-project-config-wizard ──────────────────────────

/** The three editable pattern lists of `codegraph.json`. */
export interface CodegraphConfigLists {
  exclude: string[];
  include: string[];
  deprioritize: string[];
}

/** `GET /api/codegraph/config?cwd=` → 200. Unknown keys of the file are never returned or edited. */
export interface CodegraphConfigResponse extends CodegraphConfigLists {
  exists: boolean;
}

/** `GET /api/codegraph/config/preset?cwd=` → 200. Safe to PUT back unchanged (`id` / `label` are ignored by PUT). */
export interface CodegraphPresetResponse extends CodegraphConfigLists {
  id: "monorepo" | "node-ts" | "python" | "empty";
  label: string;
}

/** `POST /api/codegraph/config/scan?cwd=` body: the lists to count against (each optional). */
export type CodegraphScanRequest = Partial<CodegraphConfigLists>;

export interface CodegraphScanRow {
  folder: string;
  count: number;
  kind: "top" | "pattern";
}

/** `POST /api/codegraph/config/scan?cwd=` → 200. Counts are approximate; exact numbers come from `status`. */
export interface CodegraphScanResponse {
  rows: CodegraphScanRow[];
  total: number;
  truncated: boolean;
  source: "git" | "walk";
}

/** `PUT /api/codegraph/config?cwd=` body: the lists to save (each optional) plus `overwrite` to replace an existing file. */
export type CodegraphConfigSaveRequest = Partial<CodegraphConfigLists> & { overwrite?: boolean };

/** `PUT /api/codegraph/config?cwd=` → 200. The file is written; NO job is started. */
export interface CodegraphConfigSaveResponse {
  saved: true;
  created: boolean;
  /** A long-lived CodeGraph process owns the index: a rebuild must wait until it stops (a job would only fail). */
  rebuildMustWait: boolean;
  lockHolder?: CodegraphLockHolder;
}

/** Config-route error body (400 invalid · 403 path-escape · 409 exists · 422 symlink/refused/invalid-json · 500 io). */
export interface CodegraphConfigError {
  error: "invalid" | "exists" | "path-escape" | "bad-root" | "symlink" | "refused" | "invalid-json" | "io";
  message?: string;
  issues?: Array<{ field: string; message: string }>;
}
