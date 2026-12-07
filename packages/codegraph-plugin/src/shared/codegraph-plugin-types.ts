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
}

/** `POST /api/codegraph/{init,sync,index}?cwd=` → 202. */
export interface CodegraphJobAck {
  status: "running";
  jobId: string;
  kind: CodegraphJobKind;
}
