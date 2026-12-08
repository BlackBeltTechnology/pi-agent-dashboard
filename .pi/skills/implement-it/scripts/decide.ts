/**
 * Pure dispatch decisions for the implement-it skill: change-name guard, the
 * `.worktrees/os-<change>` / `os/<change>` convention, the `POST /api/git/worktree`
 * body, and classification of its reply. No I/O — `dispatch.ts` does the calls.
 *
 * See change: implement-it.
 */

/** Kebab-case OpenSpec change name; never option-like or path-like. */
export function isChangeName(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/.test(name);
}

export interface Convention {
  path: string;
  branch: string;
}

/** The convention `ship-it` derives its change name from (worktree dir basename). */
export function conventionFor(mainRoot: string, change: string): Convention {
  return { path: `${mainRoot}/.worktrees/os-${change}`, branch: `os/${change}` };
}

export interface CreateBodyArgs {
  mainRoot: string;
  change: string;
  base: string;
  /** Check out an existing `os/<change>` branch instead of forking a new one. */
  existingBranch?: boolean;
}

export function createBody(a: CreateBodyArgs): Record<string, string> {
  const c = conventionFor(a.mainRoot, a.change);
  return a.existingBranch
    ? { cwd: a.mainRoot, base: c.branch, path: c.path }
    : { cwd: a.mainRoot, base: a.base, newBranch: c.branch, path: c.path };
}

export type CreateOutcome =
  | { kind: "created"; path: string; branch: string }
  /** 409 path_exists, the path is a registered worktree — reuse candidate. */
  | { kind: "registered" }
  /** 409 path_exists, the path is an unregistered (orphan) dir — orphan-cleanup candidate. */
  | { kind: "orphan" }
  /** 409 branch_exists — `os/<change>` already exists; check it out instead of forking. */
  | { kind: "branch_exists" }
  | { kind: "fatal"; code: string; message: string };

interface CreateReply {
  success?: boolean;
  code?: string;
  error?: string;
  orphanLikely?: boolean;
  data?: { path?: string; branch?: string };
}

export function classifyCreate(status: number, json: unknown): CreateOutcome {
  const r = (json && typeof json === "object" ? json : {}) as CreateReply;
  if (status >= 200 && status < 300 && r.success === true) {
    const path = r.data?.path;
    if (typeof path === "string" && path.length > 0) return { kind: "created", path, branch: r.data?.branch ?? "" };
    return { kind: "fatal", code: "no_path", message: "worktree create succeeded without a path" };
  }
  if (status === 409 && r.code === "path_exists") return r.orphanLikely === true ? { kind: "orphan" } : { kind: "registered" };
  if (status === 409 && r.code === "branch_exists") return { kind: "branch_exists" };
  if (typeof r.code === "string") return { kind: "fatal", code: r.code, message: r.error ?? r.code };
  return { kind: "fatal", code: `http_${status}`, message: `worktree create failed (HTTP ${status})` };
}

export type ReuseCheck = { reusable: true } | { reusable: false; reason: string };

/**
 * A 409 `path_exists` with `orphanLikely: false` is not proof of registration:
 * confirm the path is in `git worktree list --porcelain` and on `os/<change>`.
 */
export function reuseCheck(porcelain: string, path: string, branch: string): ReuseCheck {
  const block = porcelain.split(/\n\s*\n/).find((b) => b.split("\n").some((l) => l === `worktree ${path}`));
  if (!block) return { reusable: false, reason: `${path} is not a registered worktree` };
  const head = block.split("\n").find((l) => l.startsWith("branch refs/heads/"));
  const actual = head ? head.slice("branch refs/heads/".length) : "(detached)";
  return actual === branch ? { reusable: true } : { reusable: false, reason: `worktree ${path} is on ${actual}, expected ${branch}` };
}

const trimSlash = (p: string): string => p.replace(/\/+$/, "");

/** Live (non-ended) sessions already running in the worktree. */
export function liveSessionsIn(cwd: string, sessions: ReadonlyArray<{ id: string; cwd: string; status: string }>): string[] {
  const want = trimSlash(cwd);
  return sessions.filter((s) => s.status !== "ended" && trimSlash(s.cwd) === want).map((s) => s.id);
}

/**
 * The server hands `initialPrompt` out FIFO by cwd, so two concurrent dispatches
 * into one worktree could swap prompts. A per-worktree lock held until `spawn`
 * resolves (`session_added`, after the prompt was consumed) serializes them.
 */
export function lockDecision(holder: string | null, isAlive: (pid: number) => boolean): "acquire" | "busy" | "stale" {
  if (holder === null) return "acquire";
  const pid = Number(holder.trim());
  if (!Number.isInteger(pid) || pid <= 0) return "stale";
  return isAlive(pid) ? "busy" : "stale";
}

export type DiffSummary = { ok: true; files: Array<{ path: string; changes: number }> } | { ok: false; message: string };

/** Compact `/api/session-diff` reply; a failed reply is never an empty diff. */
export function summarizeSessionDiff(json: unknown): DiffSummary {
  const r = (json && typeof json === "object" ? json : {}) as {
    success?: boolean;
    error?: string;
    data?: { files?: Array<{ path?: string; changes?: unknown[] }> };
  };
  if (r.success !== true || !Array.isArray(r.data?.files)) {
    return { ok: false, message: r.error ?? "session diff unavailable" };
  }
  return {
    ok: true,
    files: r.data.files.map((f) => ({ path: String(f.path ?? ""), changes: Array.isArray(f.changes) ? f.changes.length : 0 })),
  };
}
