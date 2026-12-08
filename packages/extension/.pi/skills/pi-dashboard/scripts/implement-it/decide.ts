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

/**
 * The server keeps a spawn's `initialPrompt` for 60 s (`PENDING_INITIAL_PROMPT_TTL_MS`),
 * while a child may register later. Waiting past that TTL could report a child that
 * started without its prompt as a success, so the spawn wait is capped below it.
 */
export const SPAWN_TIMEOUT_CAP_MS = 55_000;

/** `--spawn-timeout` value → wait in ms: positive values capped at the TTL margin, anything else the cap. */
export function spawnTimeoutFor(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, SPAWN_TIMEOUT_CAP_MS) : SPAWN_TIMEOUT_CAP_MS;
}

export type Preflight = { ok: true } | { ok: false; code: string; message: string };

/**
 * Healthy dashboard + headless spawn strategy. Headless is a support policy: it is
 * the only strategy this skill is verified against (the dashboard/Electron default).
 */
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
      message: `spawnStrategy must be "headless" (got ${JSON.stringify(strategy)}); implement-it supports only the headless strategy`,
    };
  }
  return { ok: true };
}

export interface DiffFile {
  path: string;
  changes: number;
  diff: string;
  /** Present (true) only when the server clipped at least one of this file's change events. */
  serverTruncated?: true;
}

export type DiffSummary = { ok: true; truncated: boolean; files: DiffFile[] } | { ok: false; message: string };

/** Total diff budget across all files, truncation markers included. No per-file cap. */
export const DIFF_BUDGET = 60_000;
const TRUNC = "\n… [truncated]";

type ChangeEvent = { type?: unknown; content?: unknown; edits?: unknown; truncated?: unknown };
type FileEntry = { path: string; changes?: unknown; gitDiff?: unknown };

/** A file with Write/Edit events but no git patch: render the actions themselves. */
function renderActions(changes: ChangeEvent[]): string {
  const parts: string[] = [];
  for (const c of changes) {
    if (typeof c?.content === "string") parts.push(`[${String(c.type)}]`, c.content);
    else if (Array.isArray(c?.edits)) {
      parts.push(`[${String(c.type)}]`);
      for (const e of c.edits as Array<{ oldText?: unknown; newText?: unknown }>) parts.push(`- ${String(e?.oldText ?? "")}`, `+ ${String(e?.newText ?? "")}`);
    } else if (c?.truncated === true) parts.push(`[${String(c.type)}] (payload truncated by server)`);
  }
  return parts.join("\n");
}

const isFileEntry = (f: unknown): f is FileEntry => !!f && typeof f === "object" && typeof (f as FileEntry).path === "string";

/** Clip `full` to `budget` chars, marker included; nothing (not even a marker) fits in less than a marker. */
function clip(full: string, budget: number): { diff: string; cut: boolean } {
  if (full.length <= budget) return { diff: full, cut: false };
  return { diff: budget > TRUNC.length ? full.slice(0, budget - TRUNC.length) + TRUNC : "", cut: true };
}

/** Session-scoped `/api/session-diff` reply with each file's diff, bounded; a failed reply is never an empty diff. */
export function summarizeSessionDiff(json: unknown, budget = DIFF_BUDGET): DiffSummary {
  const r = (json && typeof json === "object" ? json : {}) as { success?: boolean; error?: string; data?: { files?: unknown } };
  const raw = r.data?.files;
  if (r.success !== true || !Array.isArray(raw) || !raw.every(isFileEntry)) {
    return { ok: false, message: r.error ?? "session diff unavailable" };
  }
  let left = budget;
  let truncated = false;
  const files = raw.map((f): DiffFile => {
    const changes = (Array.isArray(f.changes) ? f.changes : []) as ChangeEvent[];
    const full = typeof f.gitDiff === "string" && f.gitDiff !== "" ? f.gitDiff : renderActions(changes);
    const { diff, cut } = clip(full, left);
    left -= diff.length;
    truncated ||= cut;
    const serverTruncated = changes.some((c) => c?.truncated === true);
    return { path: f.path, changes: changes.length, diff, ...(serverTruncated ? { serverTruncated: true as const } : {}) };
  });
  return { ok: true, truncated, files };
}
