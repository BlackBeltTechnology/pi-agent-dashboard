/**
 * `codegraph status <cwd> --json` parser. READINESS comes from here, never from
 * `.codegraph/` existing: an interrupted `init` leaves the directory behind, and an
 * existence check would serve a partial index as whole (design D5).
 *
 * See change: add-codegraph-code-plane (tasks 2.1, 2.4).
 */
import type { IndexStatus } from "./types.js";

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The CLI reports the project root `status` resolved to (an initialized ANCESTOR when the folder itself is not). */
const projectPathOf = (r: Record<string, unknown>): { projectPath?: string } =>
  typeof r.projectPath === "string" && r.projectPath ? { projectPath: r.projectPath } : {};

/** Parse the CLI's status JSON; `undefined` for anything that is not a status object. */
export function parseStatus(text: string): IndexStatus | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.initialized !== "boolean") return undefined;
  const index = (r.index && typeof r.index === "object" ? r.index : {}) as Record<string, unknown>;
  const pc = (r.pendingChanges && typeof r.pendingChanges === "object" ? r.pendingChanges : {}) as Record<string, unknown>;
  const pending = { added: num(pc.added), modified: num(pc.modified), removed: num(pc.removed) };
  const state = typeof index.state === "string" ? index.state : null;
  const rebuildInProgress = r.rebuildInProgress === true;
  const wm = r.worktreeMismatch as { worktreeRoot?: unknown; indexRoot?: unknown } | null | undefined;
  return {
    initialized: r.initialized,
    ...projectPathOf(r),
    ready: r.initialized && state === "complete" && !rebuildInProgress,
    rebuildInProgress,
    state,
    version: typeof r.version === "string" ? r.version : null,
    fileCount: num(r.fileCount),
    nodeCount: num(r.nodeCount),
    edgeCount: num(r.edgeCount),
    lastIndexed: typeof r.lastIndexed === "string" ? r.lastIndexed : null,
    dbSizeBytes: num(r.dbSizeBytes),
    pending,
    pendingTotal: pending.added + pending.modified + pending.removed,
    languages: Array.isArray(r.languages) ? r.languages.filter((l): l is string => typeof l === "string") : [],
    worktreeMismatch:
      wm && typeof wm.worktreeRoot === "string" && typeof wm.indexRoot === "string"
        ? { worktreeRoot: wm.worktreeRoot, indexRoot: wm.indexRoot }
        : null,
  };
}
