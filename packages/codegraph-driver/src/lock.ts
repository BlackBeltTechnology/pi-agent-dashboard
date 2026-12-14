/**
 * CodeGraph lock inspection. Three lock files live in the folder's OWN CodeGraph directory:
 *   - `codegraph.lock` — plain pid, held by an indexing CLI run (always short-lived)
 *   - `writer.pid` / `rebuild.pid` — JSON `{pid, mode, startedAt, ready?}`; `mode` says who holds it:
 *     `rebuild` / `cleanup` / `handover` are short-lived, `daemon` / `direct` / `fallback` are long-lived
 *     (an MCP server owning the index). `index` writes BOTH pid files with mode `rebuild`.
 *
 * The driver checks liveness BEFORE clearing anything: a lock held by a RUNNING process is never touched.
 * `codegraph unlock` walks up to ancestors and unlinks without a liveness check, so stale files are removed
 * here, in the folder's own directory only, and `unlock` is reserved for an initialized folder.
 *
 * See change: add-codegraph-code-plane (task 2.11); codegraph-project-config-wizard (tasks 5.1, 5.2).
 */
import { lstatSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { codegraphDir } from "./codegraph-dir.js";

/** Every message CodeGraph prints for a lock/busy condition (CLI file lock, writer lock, rebuild, sqlite). */
export const LOCK_RE =
  /locked by another process|database is locked|database locked|writer lock held|file lock (?:held|unavailable)|could not acquire file lock|rebuild is in progress|another process has the database locked/i;

export type LockFileName = "codegraph.lock" | "rebuild.pid" | "writer.pid";
export type LockHolderKind = "short-lived" | "long-lived";

export type LockState =
  | { state: "none" }
  | { state: "live"; pid: number | undefined; holder: LockHolderKind; file: LockFileName; mode?: string }
  | { state: "stale"; pid: number | undefined; files: LockFileName[] };

const EMPTY_LOCK_GRACE_MS = 10_000;
const SHORT_LIVED_MODES = new Set(["rebuild", "cleanup", "handover"]);
/** Inspection order; ties between live holders resolve to the first listed (after long-lived wins). */
const LOCK_FILES: readonly LockFileName[] = ["rebuild.pid", "writer.pid", "codegraph.lock"];

export function lockPath(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.join(codegraphDir(cwd, env), "codegraph.lock");
}

/** Signal-0 liveness probe. EPERM means the process exists but is not ours — alive. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

interface Holder {
  file: LockFileName;
  pid: number | undefined;
  alive: boolean;
  holder: LockHolderKind;
  mode?: string;
}

const validPid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

/** Parse a lock file body: `codegraph.lock` is a plain pid, the pid files are JSON `{pid, mode}`. Unparseable → `{}`. */
function parseLockBody(file: LockFileName, text: string): { pid?: number; mode?: string } {
  if (file === "codegraph.lock") {
    const n = Number.parseInt(text.trim(), 10);
    return validPid(n) ? { pid: n } : {};
  }
  try {
    const parsed = JSON.parse(text.trim()) as { pid?: unknown; mode?: unknown };
    if (!validPid(parsed.pid)) return {};
    return typeof parsed.mode === "string" ? { pid: parsed.pid, mode: parsed.mode } : { pid: parsed.pid }; // no mode → unknown → long-lived
  } catch {
    return {};
  }
}

/** An unknown mode is treated as long-lived: never waited on, never cleared while the pid lives. */
function holderKind(file: LockFileName, mode: string | undefined): LockHolderKind {
  return file === "codegraph.lock" || (mode !== undefined && SHORT_LIVED_MODES.has(mode)) ? "short-lived" : "long-lived";
}

function readHolder(dir: string, file: LockFileName, isAlive: (pid: number) => boolean): Holder | undefined {
  const full = path.join(dir, file);
  let text: string;
  try {
    text = readFileSync(full, "utf8");
  } catch {
    return undefined;
  }
  const { pid, mode } = parseLockBody(file, text);
  if (pid === undefined) {
    // An empty/garbled file may be a holder mid-acquire; CodeGraph itself allows 10s of grace.
    try {
      return { file, pid: undefined, alive: Date.now() - statSync(full).mtimeMs < EMPTY_LOCK_GRACE_MS, holder: "short-lived" };
    } catch {
      return undefined;
    }
  }
  return { file, pid, alive: isAlive(pid), holder: holderKind(file, mode), ...(mode !== undefined ? { mode } : {}) };
}

/** Inspect all three locks in `cwd`'s own CodeGraph directory (never an ancestor's). */
export function inspectLock(cwd: string, isAlive: (pid: number) => boolean = pidAlive, env: NodeJS.ProcessEnv = process.env): LockState {
  const dir = codegraphDir(cwd, env);
  const holders = LOCK_FILES.map((f) => readHolder(dir, f, isAlive)).filter((h): h is Holder => h !== undefined);
  const live = holders.filter((h) => h.alive);
  if (live.length > 0) {
    const h = live.find((x) => x.holder === "long-lived") ?? live[0]!;
    return { state: "live", pid: h.pid, holder: h.holder, file: h.file, ...(h.mode !== undefined ? { mode: h.mode } : {}) };
  }
  if (holders.length > 0) return { state: "stale", pid: holders[0]!.pid, files: holders.map((h) => h.file) };
  return { state: "none" };
}

/**
 * Remove the stale lock files a `stale` inspection named, in the folder's own directory. Refuses
 * anything that is not a regular file (a symlink or directory is left alone). Returns what it removed.
 */
export function removeStaleLocks(cwd: string, lock: LockState, env: NodeJS.ProcessEnv = process.env): LockFileName[] {
  if (lock.state !== "stale") return [];
  const dir = codegraphDir(cwd, env);
  const removed: LockFileName[] = [];
  for (const file of lock.files) {
    const full = path.join(dir, file);
    try {
      if (!lstatSync(full).isFile()) continue;
      unlinkSync(full);
      removed.push(file);
    } catch {
      /* already gone, or not ours to remove */
    }
  }
  return removed;
}

/** True when the folder ITSELF holds an index database (the CLI's `unlock`/`status` walk up, so an ancestor's does not count). */
export function ownIndexExists(cwd: string, env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    return statSync(path.join(codegraphDir(cwd, env), "codegraph.db")).isFile();
  } catch {
    return false;
  }
}
