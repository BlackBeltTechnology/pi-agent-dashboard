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

function classifyFailure(status: number, r: CreateReply): CreateOutcome {
  if (status === 409 && r.code === "path_exists") return r.orphanLikely === true ? { kind: "orphan" } : { kind: "registered" };
  if (status === 409 && r.code === "branch_exists") return { kind: "branch_exists" };
  if (typeof r.code === "string") return { kind: "fatal", code: r.code, message: r.error ?? r.code };
  return { kind: "fatal", code: `http_${status}`, message: `worktree create failed (HTTP ${status})` };
}

export function classifyCreate(status: number, json: unknown): CreateOutcome {
  const r = (json && typeof json === "object" ? json : {}) as CreateReply;
  if (!(status >= 200 && status < 300 && r.success === true)) return classifyFailure(status, r);
  const path = r.data?.path;
  if (typeof path === "string" && path.length > 0) return { kind: "created", path, branch: r.data?.branch ?? "" };
  return { kind: "fatal", code: "no_path", message: "worktree create succeeded without a path" };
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

/** Live (non-ended) sessions already running in the worktree, compared by canonical path. */
export function liveSessionsIn(
  cwd: string,
  sessions: ReadonlyArray<{ id: string; cwd: string; status: string }>,
  canon: (p: string) => string = trimSlash,
): string[] {
  const want = canon(cwd);
  return sessions.filter((s) => s.status !== "ended" && canon(s.cwd) === want).map((s) => s.id);
}

/** A spawn that timed out may still register and consume its prompt: block retries this long. */
export const PENDING_GRACE_MS = 10 * 60_000;

/**
 * The server hands `initialPrompt` out FIFO by canonical cwd, so two concurrent
 * dispatches into one worktree could swap prompts. A per-cwd lock held until
 * `spawn` resolves (`session_added`, after the prompt was consumed) serializes
 * them. Holder record: `<pid>` while dispatching, `pending <epoch-ms>` after a
 * spawn that timed out (the child may still register).
 */
export function lockDecision(holder: string | null, isAlive: (pid: number) => boolean, now: number): "acquire" | "busy" | "stale" {
  if (holder === null) return "acquire";
  const text = holder.trim();
  const pending = /^pending (\d+)$/.exec(text);
  if (pending) return now - Number(pending[1]) <= PENDING_GRACE_MS ? "busy" : "stale";
  const pid = Number(text);
  if (!/^\d+$/.test(text) || pid <= 0) return "stale";
  return isAlive(pid) ? "busy" : "stale";
}

export type Preflight = { ok: true } | { ok: false; code: string; message: string };

/** Healthy dashboard + headless spawn strategy (tmux never echoes the spawn correlation id). */
export function preflightDecision(
  health: { status: number; json: unknown },
  config: { status: number; json: unknown },
): Preflight {
  if (health.status !== 200 || (health.json as { ok?: boolean } | null)?.ok !== true) {
    return { ok: false, code: "unhealthy", message: `dashboard health check failed (HTTP ${health.status})` };
  }
  const strategy = (config.json as { data?: { spawnStrategy?: unknown } } | null)?.data?.spawnStrategy;
  if (config.status !== 200 || strategy !== "headless") {
    return {
      ok: false,
      code: "unsupported_spawn_strategy",
      message: `spawnStrategy must be "headless" (got ${JSON.stringify(strategy)}); bus spawn correlation needs it`,
    };
  }
  return { ok: true };
}

export type DiffSummary =
  | { ok: true; truncated: boolean; files: Array<{ path: string; changes: number; diff: string }> }
  | { ok: false; message: string };

const TRUNC = "\n… [truncated]";

type ChangeEvent = { type?: unknown; content?: unknown; edits?: unknown };

/** A file with Write/Edit events but no git patch: render the actions themselves. */
function renderActions(changes: unknown): string {
  if (!Array.isArray(changes)) return "";
  const parts: string[] = [];
  for (const c of changes as ChangeEvent[]) {
    if (typeof c?.content === "string") parts.push(`[${String(c.type)}]`, c.content);
    else if (Array.isArray(c?.edits)) {
      parts.push(`[${String(c.type)}]`);
      for (const e of c.edits as Array<{ oldText?: unknown; newText?: unknown }>) parts.push(`- ${String(e?.oldText ?? "")}`, `+ ${String(e?.newText ?? "")}`);
    }
  }
  return parts.join("\n");
}

/** Session-scoped `/api/session-diff` reply with each file's diff, bounded; a failed reply is never an empty diff. */
export function summarizeSessionDiff(json: unknown, limits = { perFile: 8_000, total: 60_000 }): DiffSummary {
  const r = (json && typeof json === "object" ? json : {}) as {
    success?: boolean;
    error?: string;
    data?: { files?: Array<{ path?: string; changes?: unknown[]; gitDiff?: unknown }> };
  };
  if (r.success !== true || !Array.isArray(r.data?.files)) {
    return { ok: false, message: r.error ?? "session diff unavailable" };
  }
  let budget = limits.total;
  let truncated = false;
  const files = r.data.files.map((f) => {
    const full = typeof f.gitDiff === "string" && f.gitDiff !== "" ? f.gitDiff : renderActions(f.changes);
    const keep = Math.max(0, Math.min(full.length, limits.perFile, budget));
    budget -= keep;
    const cut = keep < full.length;
    truncated ||= cut;
    return { path: String(f.path ?? ""), changes: Array.isArray(f.changes) ? f.changes.length : 0, diff: cut ? full.slice(0, keep) + TRUNC : full };
  });
  return { ok: true, truncated, files };
}
