/**
 * Server-side git operations — branch listing, checkout, init, stash,
 * worktree (head probe, list, create).
 */

// Real node execFile + promisify: the platform/exec wrapper's `execFileAsync`
// lacks the `util.promisify.custom` symbol and resolves with the bare stdout
// string instead of `{ stdout, stderr }`. Precedent: `lib/path-containment.ts`.
// See change: fix-folder-header-worktree-branch-leak.
import { execFile as nodeExecFile } from "node:child_process"; // ban:child_process-ok async HEAD read needs promisify({stdout,stderr}); platform/exec wrapper loses the custom promisify shape
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { collapseCheckRollup } from "@blackbelt-technology/pi-dashboard-shared/platform/check-rollup.js";
import { type ChildProcess, execFileAsync, execFileSync, spawn, spawnSync } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import {
  checkoutRoots,
  checkoutRootsAsync,
  type GitCheckoutRoots,
  gitStatusV2Async,
  hasGitPathSegment,
} from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import { samePath } from "@blackbelt-technology/pi-dashboard-shared/platform/paths.js";
import { killProcessGroup } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import type { GitChangedFile, GitCommitResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { GitStatus } from "@blackbelt-technology/pi-dashboard-shared/types.js";
// Self-namespace import so internal callers reach these helpers through the
// module's live exports — lets tests stub them (internal lexical references
// are otherwise un-spyable). `pruneWorktrees` calls `self.resolveMainPath`.
// See change: support-non-git-init-hook.
import * as self from "./git-operations.js";
import {
  ensureWorktreeExcludeLine,
  isOrphanWorktreePath,
  parsePorcelainWorktrees,
  resolveCheckoutLocalName,
  slugifyBranch,
  type WorktreeEntry,
} from "./git-worktree.js";
import { redactGitText } from "./redact-git-text.js";
import { assertRefArg, isValidRefArg } from "./ref-arg.js";

const GIT_TIMEOUT = 15_000;

/**
 * Real node `execFile` + `promisify`, which resolves `{ stdout, stderr }` via
 * the `util.promisify.custom` symbol. The `platform/exec` wrapper's
 * `execFileAsync` does NOT carry that symbol, so `promisify` falls back to its
 * generic rule and resolves with the BARE stdout string — destructuring
 * `{ stdout }` off it yields `undefined`, and `String(undefined)` is the literal
 * `"undefined"`. That silently made every folder-HEAD read report a branch
 * named `"undefined"`. Mirrors the precedent in `lib/path-containment.ts` and
 * `pi/pi-core-checker.ts`.
 * See change: fix-folder-header-worktree-branch-leak.
 */
const execFilePromise = promisify(nodeExecFile);

/**
 * Run a git command given as an ARGV (`["git", …]` — never a shell string),
 * return trimmed stdout. Throws on failure.
 * See change: harden-server-request-surfaces.
 */
function run(argv: string[], cwd: string): string {
  return execFileSync(argv[0], argv.slice(1), {
    cwd,
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: GIT_TIMEOUT,
  }).trim();
}

/** Run a git command, return trimmed stdout or undefined on failure. */
function tryRun(argv: string[], cwd: string): string | undefined {
  try {
    return run(argv, cwd);
  } catch {
    return undefined;
  }
}

/**
 * Async twin of `execFileSync`: raw (untrimmed) stdout, rejects on failure with
 * an error carrying `stdout` / `stderr` (the `platform/exec` `execFileAsync`
 * contract). Argv form, never a shell; `windowsHide` comes from the wrapper.
 * See change: async-git-operations-on-http-routes.
 */
async function execRaw(file: string, args: readonly string[], cwd: string, env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync(file, args, {
    cwd,
    encoding: "utf-8",
    timeout: GIT_TIMEOUT,
    ...(env ? { env } : {}),
  });
  return String(stdout);
}

/** Async twin of `run`: trimmed stdout, throws on failure. */
async function runAsync(argv: string[], cwd: string): Promise<string> {
  return (await execRaw(argv[0], argv.slice(1), cwd)).trim();
}

/** Async twin of `tryRun`: trimmed stdout or `undefined` on failure. */
async function tryRunAsync(argv: string[], cwd: string): Promise<string | undefined> {
  try {
    return await runAsync(argv, cwd);
  } catch {
    return undefined;
  }
}

/**
 * True when a spawn failed because the resolved binary itself could not be
 * executed — `ENOENT` (missing) or `ENOTDIR` (a path component is not a
 * directory) with NO exit status. A real non-zero exit carries a numeric
 * `status` (sync) / numeric `code` (async `execFile`), so a string `code` with
 * `status == null` separates the two. Callers map this to the
 * dedicated `git_not_found` / `gh_not_found` stable codes instead of the
 * generic empty-stderr `git_failed`.
 * See change: harden-server-request-surfaces.
 */
function isBinaryMissing(err: unknown): boolean {
  const e = err as { code?: unknown; status?: unknown } | null;
  return e != null
    && (e.code === "ENOENT" || e.code === "ENOTDIR")
    && e.status == null;
}

/**
 * A spawn failure is a MISSING BINARY only when the directory we asked it to
 * run in exists: Node reports the same `ENOENT` / no-status error for a
 * nonexistent `cwd` even though the executable is fine. Use this at every
 * catch site that holds the `cwd` the spawn ran in.
 */
function binaryMissingAt(err: unknown, cwd: string): boolean {
  if (!isBinaryMissing(err)) return false;
  // Ask git itself whether it can enter `cwd` (no filesystem call on the
  // caller-supplied path). Run from the server's own cwd so the probe is
  // independent of `cwd`: a bad directory (nonexistent, or a regular file ->
  // ENOTDIR) makes git exit with a STATUS ("cannot change to ..."); a missing
  // binary has no status at all.
  try {
    run(["git", "-C", cwd, "--version"], process.cwd());
    return true; // git ran and entered cwd: the earlier failure was the binary
  } catch (probeErr) {
    return isBinaryMissing(probeErr);
  }
}

/**
 * Async twin of `binaryMissingAt`: the same `--version` probe run from the
 * server's own cwd, so a nonexistent / non-directory `cwd` (also `ENOENT` /
 * `ENOTDIR`, no exit status) is never mistaken for a missing binary.
 * See change: async-git-operations-on-http-routes.
 */
export async function binaryMissingAtAsync(err: unknown, cwd: string): Promise<boolean> {
  if (!isBinaryMissing(err)) return false;
  try {
    await runAsync(["git", "-C", cwd, "--version"], process.cwd());
    return true; // git ran and entered cwd: the earlier failure was the binary
  } catch (probeErr) {
    return isBinaryMissing(probeErr);
  }
}

/**
 * Probe for a missing `git` binary, independent of any caller-supplied `cwd`
 * (so a nonexistent `cwd` cannot masquerade as a missing binary). `tryRunAsync`
 * collapses every failure to `undefined`, so an entry point whose first probe
 * came back empty calls this BEFORE returning a generic code.
 */
async function gitBinaryMissingAsync(): Promise<boolean> {
  try {
    await runAsync(["git", "--version"], process.cwd());
    return false;
  } catch (err) {
    return isBinaryMissing(err);
  }
}

/** Thrown by `tryRunStrict` / `tryRunStrictAsync` when a probe could not even start `git`. */
export class GitMissingError extends Error {
  constructor() {
    super("git binary not found");
  }
}

/**
 * Like `tryRun`, but a spawn that failed because the `git` binary itself is
 * missing THROWS `GitMissingError` instead of collapsing into `undefined`.
 * An ordinary non-zero exit (ref absent, no remote, ...) still returns
 * `undefined`. Lifecycle entry points convert the throw via `guardMissing`, so
 * a missing binary can never be misread as `base_not_found` / `no_remote` /
 * "clean checkout", even on a one-shot failure.
 */
function tryRunStrict(argv: string[], cwd: string): string | undefined {
  try {
    return run(argv, cwd);
  } catch (err) {
    if (binaryMissingAt(err, cwd)) throw new GitMissingError();
    return undefined;
  }
}

/** Async twin of `tryRunStrict` (a missing binary throws `GitMissingError`). */
export async function tryRunStrictAsync(argv: string[], cwd: string): Promise<string | undefined> {
  try {
    return await runAsync(argv, cwd);
  } catch (err) {
    if (await binaryMissingAtAsync(err, cwd)) throw new GitMissingError();
    return undefined;
  }
}

/** The stable failure `guardMissingAsync` maps a missing `git` binary to. */
export type GitNotFoundFailure = { ok: false; code: "git_not_found"; stderr?: string };

/**
 * Async twin of `guardMissing`: awaits the body and maps a `GitMissingError`
 * rejection to the stable `git_not_found` instead of leaking it.
 */
export async function guardMissingAsync<R>(fn: () => Promise<R>): Promise<R | GitNotFoundFailure> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof GitMissingError) return { ok: false, code: "git_not_found" };
    throw err;
  }
}

/** Check if cwd is inside a git work tree. */
export function isGitRepo(cwd: string): boolean {
  return tryRun(["git", "rev-parse", "--is-inside-work-tree"], cwd) === "true";
}

/** Async twin of `isGitRepo`. */
export async function isGitRepoAsync(cwd: string): Promise<boolean> {
  return (await tryRunAsync(["git", "rev-parse", "--is-inside-work-tree"], cwd)) === "true";
}

function parsePorcelainPaths(output: string): string[] {
  return output
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.slice(3)); // strip 2 status chars + space
}

/** Get list of dirty files from git status --porcelain. */
export function getDirtyFiles(cwd: string): string[] {
  let output: string;
  try {
    output = execFileSync("git", ["status", "--porcelain"], {
      cwd,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: GIT_TIMEOUT,
    });
  } catch {
    return [];
  }
  return parsePorcelainPaths(output);
}

/** Async twin of `getDirtyFiles`. */
export async function getDirtyFilesAsync(cwd: string): Promise<string[]> {
  let output: string;
  try {
    output = await execRaw("git", ["status", "--porcelain"], cwd);
  } catch {
    return [];
  }
  return parsePorcelainPaths(output);
}

/**
 * Fresh working-tree dirtiness + upstream drift for `cwd`. Reuses the shared
 * porcelain-v2 parser so the on-demand server read matches the bridge
 * broadcast byte-for-byte. Returns `undefined` on an inconclusive probe
 * (git missing, not a repo, timeout). See change:
 * add-session-uncommitted-indicator-and-commit.
 */
export async function getGitStatus(cwd: string): Promise<GitStatus | undefined> {
  const res = await gitStatusV2Async({ cwd });
  return res.ok ? res.value : undefined;
}

/**
 * Error thrown by `commitFiles` carrying a stable machine-readable `code`
 * so the route can surface it to the dialog without string-matching stderr.
 */
export class GitCommitError extends Error {
  public code: | "not-a-repo"
      | "path-escape"
      | "no-files"
      | "empty-message"
      | "stage-failed"
      | "commit-failed";

  constructor(
    code:
      | "not-a-repo"
      | "path-escape"
      | "no-files"
      | "empty-message"
      | "stage-failed"
      | "commit-failed",
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "GitCommitError";
  }
}

/**
 * Resolve each repo-relative `file` against `cwd` and confirm it stays inside
 * `cwd`. Rejects absolute paths and `..` traversal that would escape the
 * working tree, AND root-equivalent inputs (`""`, `"."`, cwd itself) that would
 * resolve to `git add -- .` and stage the WHOLE tree instead of a chosen file.
 * Returns the sanitized repo-relative paths (normalized) for use in the
 * `git add -- <paths>` argv. Throws `GitCommitError` (`path-escape`) on the
 * first offender. See change:
 * add-session-uncommitted-indicator-and-commit (security-hardening).
 */
export function assertPathsInside(cwd: string, files: string[]): string[] {
  const root = path.resolve(cwd);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  return files.map((f) => {
    const abs = path.resolve(root, f);
    // Root-equivalent (empty / "." / cwd itself) would stage everything — the
    // picker always supplies concrete file paths, so reject it explicitly.
    if (abs === root) {
      throw new GitCommitError("path-escape", `path resolves to the repo root, not a file: ${JSON.stringify(f)}`);
    }
    if (!abs.startsWith(rootWithSep)) {
      throw new GitCommitError("path-escape", `path escapes cwd: ${f}`);
    }
    // Return the path relative to cwd so the argv is stable regardless of
    // how the client expressed it. `--` in the git argv still guards against
    // a leading-dash path being read as a flag.
    return path.relative(root, abs);
  });
}

/** Spawn git with an argv (no shell) and optional stdin. Never interpolates. */
function runGitCapture(
  args: string[],
  cwd: string,
  stdin?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let child: ChildProcess;
    try {
      child = spawn("git", args, {
        cwd,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (err) {
      reject(err);
      return;
    }
    let settled = false;
    const done = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); fn(); };
    // Timeout: SIGTERM, then SIGKILL escalation, then reject so a wedged git
    // never leaves the promise pending forever.
    const timer = setTimeout(() => {
      try { child.kill("SIGTERM"); } catch { /* ignore */ }
      setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* ignore */ } }, 2_000);
      done(() => reject(new Error(`git timed out after ${GIT_TIMEOUT}ms: git ${args[0]}`)));
    }, GIT_TIMEOUT);
    child.stdout?.on("data", (c: Buffer) => { stdout += c.toString("utf-8"); });
    child.stderr?.on("data", (c: Buffer) => { stderr += c.toString("utf-8"); });
    child.on("error", (err) => { done(() => reject(err)); });
    child.on("close", (code) => {
      done(() => resolve({ code: code ?? -1, stdout, stderr }));
    });
    if (stdin !== undefined) {
      child.stdin?.end(stdin);
    } else {
      child.stdin?.end();
    }
  });
}

/**
 * Stage the selected `files` and commit them with `message`.
 *
 * Security invariants (security-hardening):
 *   - argv arrays only — NO shell, so metacharacters in paths cannot execute.
 *   - message via `git commit -F -` stdin — never interpolated into a command
 *     string; multi-line bodies and `$()`/backticks are committed verbatim.
 *   - every path is `assertPathsInside(cwd)`-guarded before staging.
 *
 * Stages ONLY the selected paths (`git add -- <files>`), then commits the
 * index. Because staging is scoped to the chosen files, unselected changes
 * stay in the working tree. Returns `{ commitHash, subject }`.
 *
 * See change: add-session-uncommitted-indicator-and-commit.
 */
export async function commitFiles(opts: {
  cwd: string;
  message: string;
  files: string[];
}): Promise<GitCommitResult> {
  const { cwd, message, files } = opts;
  if (!(await self.isGitRepoAsync(cwd))) throw new GitCommitError("not-a-repo", "cwd is not a git repository");
  if (files.length === 0) throw new GitCommitError("no-files", "no files selected");
  if (message.trim().length === 0) throw new GitCommitError("empty-message", "commit message is empty");

  const safePaths = assertPathsInside(cwd, files);

  const staged = await runGitCapture(["add", "--", ...safePaths], cwd);
  if (staged.code !== 0) {
    throw new GitCommitError("stage-failed", redactGitText(staged.stderr.trim() || "git add failed", { root: cwd }));
  }

  const committed = await runGitCapture(["commit", "-F", "-", "--", ...safePaths], cwd, message);
  if (committed.code !== 0) {
    throw new GitCommitError("commit-failed", redactGitText(committed.stderr.trim() || "git commit failed", { root: cwd }));
  }

  const head = await runGitCapture(["rev-parse", "HEAD"], cwd);
  const subjectRes = await runGitCapture(["log", "-1", "--pretty=%s"], cwd);
  return {
    commitHash: head.stdout.trim(),
    subject: subjectRes.stdout.trim(),
  };
}

/**
 * List changed files (staged, unstaged, untracked) with per-file line
 * additions/deletions for the commit dialog picker. Parses
 * `git status --porcelain=v2 --branch` for the file set + state, and
 * `git diff --numstat` (HEAD, then untracked via /dev/null) for counts.
 * Untracked files report their full line count as additions.
 * See change: add-session-uncommitted-indicator-and-commit.
 */
export async function getChangedFiles(cwd: string): Promise<GitChangedFile[]> {
  const statusRes = await runGitCapture(["status", "--porcelain=v2", "--branch"], cwd);
  // Propagate a real git failure instead of masking it as "no changes". A
  // clean tree still exits 0 with empty stdout → `[]` below.
  if (statusRes.code !== 0) {
    throw new GitCommitError("not-a-repo", redactGitText(statusRes.stderr.trim() || "git status failed", { root: cwd }));
  }

  const files: GitChangedFile[] = [];
  for (const line of statusRes.stdout.split("\n")) {
    if (line.length === 0) continue;
    const kind = line[0];
    if (kind === "?") {
      files.push({ path: line.slice(2), state: "untracked" });
      continue;
    }
    if (kind === "1" || kind === "2" || kind === "u") {
      const parts = line.split(" ");
      const xy = parts[1] ?? "..";
      // Fixed field count before the path: 8 for `1`, 9 for `2` (rename
      // score), 10 for `u` (three stage hashes). For renames the path field
      // is `<newPath>\t<origPath>` — take the new path before the tab. Paths
      // may contain spaces, so rejoin the remaining tokens.
      const skip = kind === "1" ? 8 : kind === "2" ? 9 : 10;
      const p = parts.slice(skip).join(" ").split("\t")[0];
      const staged = xy[0] !== ".";
      files.push({ path: p, state: staged ? "staged" : "unstaged" });
    }
  }

  // Diffstat counts (best-effort; picker still works without them).
  const numstat = await runGitCapture(["diff", "HEAD", "--numstat"], cwd);
  if (numstat.code === 0) {
    const counts = new Map<string, { additions: number; deletions: number }>();
    for (const line of numstat.stdout.split("\n")) {
      if (!line) continue;
      const [add, del, ...rest] = line.split("\t");
      const p = rest.join("\t");
      counts.set(p, {
        additions: add === "-" ? 0 : parseInt(add, 10) || 0,
        deletions: del === "-" ? 0 : parseInt(del, 10) || 0,
      });
    }
    for (const f of files) {
      const c = counts.get(f.path);
      if (c) { f.additions = c.additions; f.deletions = c.deletions; }
    }
  }
  return files;
}

export interface BranchInfo {
  current: string;
  detached: boolean;
  branches: Array<{ name: string; isRemote: boolean; isCurrent: boolean }>;
}

/** List all local and remote branches sorted by most recent commit. */
export async function listBranches(cwd: string): Promise<BranchInfo> {
  // Detect current branch / detached HEAD
  const headRef = await tryRunAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd);

  // Empty repo (no commits yet)
  if (!headRef) {
    // Try to read the default branch name from HEAD
    const symbolic = await tryRunAsync(["git", "symbolic-ref", "--short", "HEAD"], cwd);
    return {
      current: symbolic ?? "main",
      detached: false,
      branches: [],
    };
  }
  const detached = headRef === "HEAD";
  const current = detached
    ? await runAsync(["git", "rev-parse", "--short", "HEAD"], cwd)
    : headRef;

  // List all branches with committer date sorting
  const format = "%(refname:short)%(HEAD)";
  const rawLocal = await tryRunAsync(
    ["git", "branch", "--sort=-committerdate", `--format=${format}`],
    cwd
  ) ?? "";
  const rawRemote = await tryRunAsync(
    ["git", "branch", "-r", "--sort=-committerdate", `--format=${format}`],
    cwd
  ) ?? "";

  const localBranches: BranchInfo["branches"] = [];
  for (const line of rawLocal.split("\n").filter(Boolean)) {
    // `%(HEAD)` appends `*` for the current branch (git forbids `*` in ref names).
    const t = line.trim();
    const isCurrent = t.endsWith("*");
    const name = (isCurrent ? t.slice(0, -1) : t).trim();
    if (!name) continue;
    localBranches.push({ name, isRemote: false, isCurrent });
  }

  // Collect local branch names for dedup
  const localNames = new Set(localBranches.map((b) => b.name));

  const remoteBranches: BranchInfo["branches"] = [];
  for (const line of rawRemote.split("\n").filter(Boolean)) {
    const t = line.trim();
    const name = (t.endsWith("*") ? t.slice(0, -1) : t).trim();
    // Skip HEAD pointers like "origin/HEAD"
    if (name.endsWith("/HEAD")) continue;
    // Skip remote branches that have a local counterpart
    const localName = name.replace(/^[^/]+\//, ""); // "origin/foo" → "foo"
    if (localNames.has(localName)) continue;
    remoteBranches.push({ name, isRemote: true, isCurrent: false });
  }

  return {
    current,
    detached,
    branches: [...localBranches, ...remoteBranches],
  };
}

export interface CheckoutResult {
  success: true;
  stashed?: boolean;
}

export interface CheckoutDirty {
  success: false;
  dirty: true;
  files: string[];
}

/**
 * Pure ref validation for `checkoutBranch` (no git process): `branch` and the local name derived from it
 * by stripping the remote prefix must both be safe positional arguments. Exported so the route can run it
 * BEFORE taking the repository lock (computing the lock key spawns git).
 */
export function assertCheckoutRefs(branch: string): void {
  assertRefArg(branch, "branch");
  if (branch.includes("/")) {
    // The derived name reaches `git checkout [-b] <localName>`: validate it too (`origin/-x`, `origin/`).
    assertRefArg(branch.replace(/^[^/]+\//, ""), "local branch name");
  }
}

/**
 * Checkout a branch. Returns dirty info if working tree is dirty and stash=false.
 * Throws `InvalidRefError` (before ANY git process starts) when `branch`, or the local name
 * derived from it by stripping the remote prefix, is not a safe positional git argument.
 * See change: harden-git-terminal-plugin-boundaries (B1r).
 */
export async function checkoutBranch(
  cwd: string,
  branch: string,
  stash: boolean
): Promise<CheckoutResult | CheckoutDirty> {
  assertCheckoutRefs(branch);
  // Check if this is a remote branch that needs a local tracking branch
  const isRemote = branch.includes("/");
  const localName = isRemote ? branch.replace(/^[^/]+\//, "") : branch;

  // Already on this branch?
  const headRef = await tryRunAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (headRef === branch) return { success: true };

  const dirtyFiles = await getDirtyFilesAsync(cwd);

  if (dirtyFiles.length > 0 && !stash) {
    return { success: false, dirty: true, files: dirtyFiles };
  }

  let stashed = false;
  if (dirtyFiles.length > 0 && stash) {
    await runAsync(["git", "stash", "push", "-u", "-m", "pi-dashboard-auto-stash"], cwd);
    stashed = true;
  }

  if (isRemote) {
    // Check if local branch exists
    const localExists = await tryRunAsync(["git", "rev-parse", "--verify", `refs/heads/${localName}`], cwd);
    if (!localExists) {
      await runAsync(["git", "checkout", "-b", localName, branch], cwd);
      return { success: true, stashed };
    }
    // Local branch exists, just checkout
    await runAsync(["git", "checkout", localName], cwd);
    return { success: true, stashed };
  }

  await runAsync(["git", "checkout", branch], cwd);
  return { success: true, stashed };
}

/** Initialize a git repository. Throws if already a git repo. */
export async function gitInit(cwd: string): Promise<void> {
  if (await isGitRepoAsync(cwd)) {
    throw new Error("already a git repository");
  }
  await runAsync(["git", "init"], cwd);
}

export interface StashPopResult {
  conflicts: boolean;
}

// ── Worktree operations ────────────────────────────────────────────────────────────────
// See change: add-worktree-spawn-dialog.

export interface HeadInfo {
  /** Current branch name, or `null` for detached HEAD. */
  branch: string | null;
  detached: boolean;
  /** Short HEAD SHA, or `null` when the repo is empty (no commits yet). */
  sha: string | null;
  /**
   * True iff `.gitmodules` exists at the repo's top level. Used by the
   * worktree dialog to surface a "submodules will not be initialized"
   * footnote. Cheap stat-only probe; never spawns git. Optional on the
   * wire to keep older clients happy.
   */
  hasSubmodules?: boolean;
}

/**
 * Async git runner: trimmed stdout, or `undefined` on any failure. Uses async
 * `execFile` so the git subprocess never blocks the main event loop (unlike the
 * synchronous `run`/`tryRun` above). See change:
 * attribute-openspec-poll-eventloop-stalls.
 */
async function tryRunFileAsync(args: string[], cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFilePromise("git", args, {
      cwd,
      encoding: "utf-8",
      timeout: GIT_TIMEOUT,
      // Restored explicitly: bypassing the `platform/exec` wrapper also bypasses
      // its `windowsHide: true` default, and this runs on every poll cycle —
      // without it the folder-HEAD fan-out flashes console windows on Windows.
      windowsHide: true,
    });
    return String(stdout).trim();
  } catch {
    return undefined;
  }
}

/**
 * Async, non-blocking HEAD read for the folder-head poll. Mirrors `readHead`'s
 * branch/sha derivation (branch name on a branch; detached + short SHA
 * otherwise) but via async `execFile`, so the per-folder git spawns never form
 * one synchronous burst on the poll `setInterval` turn. Intentionally SKIPS the
 * `.gitmodules` submodule probe `readHead` does — the folder-head poll consumes
 * only `deriveDisplayBranch(head)` (branch/sha); the worktree dialog keeps using
 * the sync `readHead` when it needs `hasSubmodules`. See change:
 * attribute-openspec-poll-eventloop-stalls.
 */
export async function readHeadDisplayAsync(cwd: string): Promise<HeadInfo> {
  const symbolic = await tryRunFileAsync(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd);
  const sha = (await tryRunFileAsync(["rev-parse", "--short", "HEAD"], cwd)) ?? null;
  if (symbolic) {
    return { branch: symbolic, detached: false, sha };
  }
  return { branch: null, detached: sha !== null, sha };
}

/** Read HEAD state of a git repo. */
export function readHead(cwd: string): HeadInfo {
  // Detect detached HEAD via symbolic-ref --quiet (exits non-zero when detached).
  const symbolic = tryRun(["git", "symbolic-ref", "--quiet", "--short", "HEAD"], cwd);
  const sha = tryRun(["git", "rev-parse", "--short", "HEAD"], cwd) ?? null;
  // `.gitmodules` lives at the worktree's top level (or the main
  // checkout's). Use the worktree's own top level so the probe is correct
  // whether the dialog is opened from a sibling worktree or main.
  const topLevel = tryRun(["git", "rev-parse", "--show-toplevel"], cwd);
  const hasSubmodules = topLevel ? fs.existsSync(path.join(topLevel, ".gitmodules")) : false;
  if (symbolic) {
    return { branch: symbolic, detached: false, sha, hasSubmodules };
  }
  // No symbolic ref → either detached or empty repo.
  return {
    branch: null,
    detached: sha !== null,
    sha,
    hasSubmodules,
  };
}

/**
 * Async twin of `readHead` (full shape incl. `hasSubmodules`) for the route
 * path — every git probe runs off the event loop.
 * See change: async-git-operations-on-http-routes.
 */
export async function readHeadAsync(cwd: string): Promise<HeadInfo> {
  const symbolic = await tryRunAsync(["git", "symbolic-ref", "--quiet", "--short", "HEAD"], cwd);
  const sha = (await tryRunAsync(["git", "rev-parse", "--short", "HEAD"], cwd)) ?? null;
  const topLevel = await tryRunAsync(["git", "rev-parse", "--show-toplevel"], cwd);
  const hasSubmodules = topLevel ? fs.existsSync(path.join(topLevel, ".gitmodules")) : false;
  if (symbolic) {
    return { branch: symbolic, detached: false, sha, hasSubmodules };
  }
  return { branch: null, detached: sha !== null, sha, hasSubmodules };
}

/**
 * Resolve the directory containing this checkout's git `HEAD` file, worktree-
 * aware. For a main checkout returns `<cwd>/.git`; for a linked worktree
 * (whose `.git` is a file) returns the per-worktree gitdir
 * (`<main>/.git/worktrees/<name>`). Returns `null` when `cwd` is not a git
 * repository. Used by the folder-HEAD watcher to pick the directory to watch.
 * See change: refresh-folder-header-branch.
 */
export function resolveGitDir(cwd: string): string | null {
  const out = tryRun(["git", "rev-parse", "--git-dir"], cwd);
  if (!out) return null;
  return path.isAbsolute(out) ? out : path.join(cwd, out);
}

/**
 * List all worktrees of the repository containing `cwd`.
 *
 * `opts.mainPath` threads an already-resolved main checkout (D7: at most ONE
 * resolution per distinct `cwd` per request — a caller that resolved for its
 * own guard MUST pass it here rather than let this function re-resolve).
 */
export function listWorktrees(cwd: string, opts?: { mainPath?: string | null }): WorktreeEntry[] {
  // D4: `isMain` is RESOLVED, not positional. One `resolveMainPath` per CALL
  // (D7 — not per entry). Reusing the wrapper (not a raw `checkoutRoots`
  // call) means the `.git`-segment rejection cannot be forgotten here: a
  // crafted `core.worktree` equal to a git-dir path must never stamp that
  // record main. When no main resolves (bare hub), NO entry is main.
  const mainPath = opts && "mainPath" in opts ? opts.mainPath : resolveMainPath(cwd);
  const stdout = run(["git", "worktree", "list", "--porcelain"], cwd);
  return toWorktreeEntries(stdout, mainPath);
}

/**
 * `exists` reports whether the registration still has a directory on disk.
 * One `statSync` per entry; the cost is noise next to the git spawn.
 * See change: manage-worktrees-filter-cleanup.
 */
function toWorktreeEntries(stdout: string, mainPath: string | null | undefined): WorktreeEntry[] {
  return parsePorcelainWorktrees(stdout).map((entry) => ({
    ...entry,
    isMain: mainPath != null && samePath(entry.path, mainPath),
    exists: fs.existsSync(entry.path),
  }));
}

/**
 * Async twin of `listWorktrees` (same `opts.mainPath` threading, D7) for the
 * route path. See change: async-git-operations-on-http-routes.
 */
export async function listWorktreesAsync(cwd: string, opts?: { mainPath?: string | null }): Promise<WorktreeEntry[]> {
  const mainPath = opts && "mainPath" in opts ? opts.mainPath : await self.resolveMainPathAsync(cwd);
  const stdout = await runAsync(["git", "worktree", "list", "--porcelain"], cwd);
  return toWorktreeEntries(stdout, mainPath);
}

/**
 * `git worktree prune` in the resolved main worktree. Repo-global: clears
 * EVERY stale registration, not just one. Returns the pruned count parsed
 * from `--verbose` output.
 *
 * See change: manage-worktrees-filter-cleanup.
 */
export function pruneWorktrees(
  cwd: string,
): LifecycleSuccess<{ pruned: number }> | LifecycleFailure<"not_a_worktree" | "git_failed"> {
  const mainPath = self.resolveMainPath(cwd);
  if (!mainPath) return { ok: false, code: "not_a_worktree" };
  try {
    // ARGV form, no shell. `--verbose` writes its "Removing <name>: <reason>"
    // lines to STDERR, so both streams are captured and scanned rather than
    // redirecting with `2>&1`, which would require a shell.
    const res = spawnSync("git", ["worktree", "prune", "--verbose"], {
      cwd: mainPath,
      encoding: "utf-8",
      timeout: GIT_TIMEOUT,
    });
    if (res.status !== 0) {
      return { ok: false, code: "git_failed", stderr: String(res.stderr ?? "") };
    }
    const pruned = countPruned(String(res.stdout ?? ""), String(res.stderr ?? ""));
    return { ok: true, data: { pruned } };
  } catch (err: any) {
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return { ok: false, code: "git_failed", stderr };
  }
}

/** Async twin of `pruneWorktrees` for the route path. */
export async function pruneWorktreesAsync(
  cwd: string,
): Promise<LifecycleSuccess<{ pruned: number }> | LifecycleFailure<"not_a_worktree" | "git_failed">> {
  const mainPath = await self.resolveMainPathAsync(cwd);
  if (!mainPath) return { ok: false, code: "not_a_worktree" };
  try {
    // `--verbose` writes its "Removing <name>: <reason>" lines to STDERR, so
    // both streams are captured and scanned (no `2>&1`, which needs a shell).
    const { stdout, stderr } = await execFileAsync("git", ["worktree", "prune", "--verbose"], {
      cwd: mainPath,
      encoding: "utf-8",
      timeout: GIT_TIMEOUT,
    });
    return { ok: true, data: { pruned: countPruned(String(stdout ?? ""), String(stderr ?? "")) } };
  } catch (err) {
    const e = err as { stderr?: unknown; message?: unknown } | null;
    const stderr = String(e?.stderr ?? e?.message ?? "");
    return { ok: false, code: "git_failed", stderr };
  }
}

function countPruned(stdout: string, stderr: string): number {
  return `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .filter((l) => /^Removing /.test(l.trim())).length;
}

export type AddWorktreeError =
  | "not_a_repo"
  | "cwd_invalid"
  /** A caller-supplied ref / path is option-like or has control characters (B1r). */
  | "invalid_ref"
  | "branch_in_use"
  | "branch_exists"
  | "path_exists"
  | "base_not_found"
  | "git_failed"
  /** The resolved git binary could not be executed (ENOENT/ENOTDIR, no exit status). */
  | "git_not_found";

export interface AddWorktreeSuccess {
  ok: true;
  path: string;
  branch: string;
  /** True iff this call appended `.worktrees/` to `.git/info/exclude`. */
  excludeAppended: boolean;
}

export interface AddWorktreeFailure {
  ok: false;
  error: AddWorktreeError;
  message: string;
  stderr?: string;
  /**
   * Set on `path_exists` returns. `true` when the target path exists on
   * disk but is NOT a registered worktree (likely orphan from a previous
   * failed attempt); `false` when the path IS a registered worktree.
   * Undefined for non-`path_exists` errors.
   * See change: openspec-worktree-spawn-button.
   */
  orphanLikely?: boolean;
}

function invalidRef(what: string): { ok: false; error: "invalid_ref"; message: string } {
  return { ok: false, error: "invalid_ref", message: `invalid ${what}` };
}

export interface AddWorktreeOptions {
  /** Cwd inside the parent repo (any worktree's path resolves to the same parent). */
  cwd: string;
  /** Base ref to fork from (local or `origin/<x>`). In checkout mode (no
   *  `newBranch`) this is the existing branch ref to check out. */
  base: string;
  /**
   * New branch name to create at the worktree's HEAD (fork mode). When
   * omitted the server runs `git worktree add <path> <base>` (checkout
   * mode) — `base` carries the existing branch ref.
   * See change: worktree-checkout-existing-branch.
   */
  newBranch?: string;
  /** Optional explicit path; derived from slug when absent. */
  path?: string;
  /** Pass `--force` to `git worktree add` (defaults to false). */
  force?: boolean;
}

// ── Bounded async git runner + worktree-add cleanup ───────────────────────
// `git worktree add` checks out the whole tree (~27k files here) and can take
// minutes under load, so it MUST NOT run on the event loop (the old sync
// `execFileSync` froze every HTTP/WS request) and must not be killed by the
// shared 15 s `GIT_TIMEOUT`. On a budget overrun the whole process group is
// killed and ONLY this request's residue is removed.
// See change: make-worktree-add-async.

/** Budget for one `git worktree add` (checkout of a large tree under load). */
export const WORKTREE_ADD_TIMEOUT_MS = 120_000;

/** SIGTERM→SIGKILL grace handed to `killProcessGroup` on a budget overrun. */
const KILL_GRACE_MS = 5_000;

export interface GitBoundedResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** The `'error'` event (ENOENT/ENOTDIR) — feeds `binaryMissingAt`. */
  spawnError?: NodeJS.ErrnoException;
  /**
   * True only when the SERVER sent the kill because the budget elapsed AND the
   * child did not end with a clean exit 0 (exit 0 wins a timer/reap race). A
   * child that ends by itself, or by an external signal, is never "by budget".
   */
  killedByBudget: boolean;
}

/** Internal test seam — never reachable from a route (not in `AddWorktreeOptions`). */
export interface AddWorktreeInternal {
  budgetMs?: number;
  /** Replaces `["git"]` for the `worktree add` call only: `[node, slow-git.mjs]`. */
  gitCommand?: readonly [string, ...string[]];
}

export interface RunGitBoundedOptions {
  cwd: string;
  budgetMs: number;
  gitCommand?: readonly [string, ...string[]];
  env?: NodeJS.ProcessEnv;
  /** Test seams (fake child / injected kill). */
  spawnFn?: typeof spawn;
  killGroup?: (pid: number) => Promise<unknown>;
}

/** Spawn git off the event loop with its own timer; never rejects. */
export function runGitBounded(args: readonly string[], opts: RunGitBoundedOptions): Promise<GitBoundedResult> {
  return new Promise<GitBoundedResult>((resolve) => {
    const [cmd, ...pre] = opts.gitCommand ?? (["git"] as const);
    const spawnImpl = opts.spawnFn ?? spawn;
    const killGroup = opts.killGroup ?? ((pid: number) => killProcessGroup(pid, { timeoutMs: KILL_GRACE_MS }));
    let stdout = "";
    let stderr = "";
    let spawnError: NodeJS.ErrnoException | undefined;
    let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let killSent = false;
    let killDone: Promise<unknown> | undefined;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(drain);
      const code = exit?.code ?? null;
      const signal = exit?.signal ?? null;
      const clean = code === 0 && signal === null && !spawnError;
      const result: GitBoundedResult = { code, signal, stdout, stderr, spawnError, killedByBudget: killSent && !clean };
      // After a budget kill the leader may be gone while a checkout descendant still lives: the
      // group kill (SIGTERM → grace → SIGKILL) must have CONFIRMED the group is down before the
      // caller runs destructive cleanup or releases the repository lock.
      if (killDone !== undefined) killDone.then(() => resolve(result), () => resolve(result));
      else resolve(result);
    };

    let child: ChildProcess;
    try {
      child = spawnImpl(cmd, [...pre, ...args], {
        cwd: opts.cwd,
        env: opts.env,
        stdio: ["ignore", "pipe", "pipe"],
        // POSIX: own process group so the kill reaches git's children (the
        // `reset --hard` checkout child outlives a parent-only kill). Windows:
        // `killProcessGroup` delegates to `taskkill /F /T`, no group needed.
        detached: process.platform !== "win32", // platform-branch-ok: process group leader is POSIX-only
      });
    } catch (err) {
      spawnError = err as NodeJS.ErrnoException;
      finish();
      return;
    }
    child.stdout?.on("data", (d) => { stdout += String(d); });
    child.stderr?.on("data", (d) => { stderr += String(d); });
    child.on("error", (err) => { spawnError = err as NodeJS.ErrnoException; finish(); });
    // 'exit' carries the status; 'close' (pipes drained) normally finishes. A
    // grandchild holding the pipes open must not hang us, hence the drain cap.
    child.on("exit", (code, signal) => {
      exit = { code, signal };
      clearTimeout(drain);
      drain = setTimeout(finish, 1000);
    });
    child.on("close", (code, signal) => {
      exit ??= { code, signal };
      finish();
    });
    timer = setTimeout(() => {
      if (exit || settled) return;
      killSent = true;
      killDone = child.pid ? killGroup(child.pid) : Promise.resolve();
      const afterKill = () => {
        if (settled) return;
        clearTimeout(drain);
        drain = setTimeout(finish, 1000);
      };
      // Two-arg `then`: a rejected kill still falls through to the drain cap.
      killDone.then(afterKill, afterKill);
    }, opts.budgetMs);
  });
}

/** Bounded `git <args>` capture for the short cleanup/probe calls (15 s each). */
async function gitCapture(cwd: string, args: readonly string[]): Promise<{ ok: boolean; stdout: string }> {
  const res = await runGitBounded(args, { cwd, budgetMs: GIT_TIMEOUT });
  return { ok: res.code === 0 && res.signal === null && !res.spawnError, stdout: res.stdout.trim() };
}

interface AddSnapshot {
  /** Absolute common git dir (`<common>/worktrees/*` = linked-worktree admin dirs), or null. */
  commonDir: string | null;
  adminBefore: Set<string>;
  /** Pre-existing target is a symlink: never cleaned (design Decision 3). */
  targetIsSymlink: boolean;
  /** Branch this request will create (fork / `pr-<N>`) or DWIM-create (checkout). */
  branch?: { name: string; preexisted: boolean; startCommit?: string };
}

/**
 * `true` when `ref` exists OR the probe could not tell (timeout, spawn failure): only a CONFIRMED
 * absence (`show-ref --quiet` exits 1) allows a timeout cleanup to delete a ref it did not prove it created.
 */
async function refPreexisted(cwd: string, ref: string): Promise<boolean> {
  try {
    await runAsync(["git", "show-ref", "--verify", "--quiet", ref], cwd);
    return true;
  } catch (err) {
    // Async `execFile` reports a non-zero exit as a numeric `code` (no `status`).
    return (err as { code?: unknown } | null)?.code !== 1;
  }
}

/**
 * Record what existed BEFORE the first mutating git call, so a timeout cleanup
 * removes only this request's residue. Read-only: a pre-existing EMPTY real directory
 * target is left in place (git accepts it); only a timeout removes it, since nothing
 * but this request's checkout can be inside it. `target` is absolute (resolved against `cwd`).
 */
async function takeAddSnapshot(
  cwd: string,
  target: string,
  branch?: { name: string; startRef: string },
): Promise<AddSnapshot> {
  const commonDir = await resolveCommonDirAbsAsync(cwd);
  let adminBefore = new Set<string>();
  if (commonDir) {
    try { adminBefore = new Set(fs.readdirSync(path.join(commonDir, "worktrees"))); } catch { /* none yet */ }
  }
  let targetIsSymlink = false;
  try { targetIsSymlink = fs.lstatSync(target).isSymbolicLink(); } catch { /* absent */ }
  let branchInfo: AddSnapshot["branch"];
  if (branch) {
    const preexisted = await refPreexisted(cwd, `refs/heads/${branch.name}`);
    const startCommit = preexisted
      ? undefined
      : await tryRunAsync(["git", "rev-parse", "--verify", `${branch.startRef}^{commit}`], cwd);
    branchInfo = { name: branch.name, preexisted, startCommit };
  }
  return { commonDir, adminBefore, targetIsSymlink, branch: branchInfo };
}

/**
 * `realpath` of the parent + basename: tolerant of a target that no longer exists. `.native` so a Windows
 * 8.3 short name (`RUNNER~1`) expands to the long path git writes into the `gitdir` link.
 */
function realishPath(p: string): string {
  try { return path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p)); } catch { return path.resolve(p); }
}

/** Delete every `<common>/worktrees/<id>` created by this request whose gitdir names `<target>/.git`. */
async function removeOwnRegistrations(snap: AddSnapshot, target: string): Promise<void> {
  if (!snap.commonDir) throw new Error("common dir unknown");
  const adminRoot = path.join(snap.commonDir, "worktrees");
  let entries: string[];
  try { entries = await fs.promises.readdir(adminRoot); } catch { return; }
  const want = [path.join(target, ".git"), path.join(realishPath(target), ".git")];
  for (const id of entries) {
    if (snap.adminBefore.has(id)) continue;
    let gitdir: string;
    try { gitdir = (await fs.promises.readFile(path.join(adminRoot, id, "gitdir"), "utf-8")).trim(); } catch { continue; }
    // `worktree.useRelativePaths` makes git write the link relative to the admin entry.
    if (!path.isAbsolute(gitdir)) gitdir = path.resolve(adminRoot, id, gitdir);
    if (want.some((w) => samePath(gitdir, w))) {
      await fs.promises.rm(path.join(adminRoot, id), { recursive: true, force: true });
    }
  }
}

/**
 * Own-residue cleanup after a budget kill (design Decision 3): each step is
 * best-effort and independent. Returns `""` or ` (cleanup incomplete: …)`.
 */
async function cleanupTimedOutAdd(
  cwd: string,
  target: string,
  snap: AddSnapshot,
  prRef?: { ref: string; preexisted: boolean },
): Promise<string> {
  const incomplete: string[] = [];
  if (snap.targetIsSymlink) {
    incomplete.push("target is a symlink");
  } else {
    try { await removeOwnRegistrations(snap, target); } catch (err) {
      console.error("[git-worktree] timeout cleanup: registration removal failed:", err);
      incomplete.push("registration");
    }
    try { await fs.promises.rm(target, { recursive: true, force: true }); } catch (err) {
      console.error("[git-worktree] timeout cleanup: target removal failed:", err);
      incomplete.push("target directory");
    }
  }
  const b = snap.branch;
  if (b && !b.preexisted && b.startCommit) {
    const cur = await gitCapture(cwd, ["rev-parse", "--verify", `refs/heads/${b.name}^{commit}`]);
    if (cur.ok) {
      if (cur.stdout !== b.startCommit) incomplete.push(`branch ${b.name} moved`);
      else if (!(await gitCapture(cwd, ["branch", "-D", "--", b.name])).ok) incomplete.push(`branch ${b.name}`);
    }
  }
  if (prRef && !prRef.preexisted) {
    if (!(await gitCapture(cwd, ["update-ref", "-d", prRef.ref])).ok) incomplete.push(prRef.ref);
  }
  return incomplete.length ? ` (cleanup incomplete: ${incomplete.join(", ")})` : "";
}

function budgetLabel(ms: number): string {
  return `${Number((ms / 1000).toFixed(1))}s`;
}

type BoundedAddOutcome =
  | { ok: true }
  | { ok: false; res: GitBoundedResult; timeoutMessage?: string };

/** Run `git worktree add` under its budget; on overrun kill the group and clean own residue. */
async function runBoundedWorktreeAdd(p: {
  cwd: string;
  args: readonly string[];
  target: string;
  snapshot: AddSnapshot;
  internal?: AddWorktreeInternal;
  prRef?: { ref: string; preexisted: boolean };
}): Promise<BoundedAddOutcome> {
  const budgetMs = p.internal?.budgetMs ?? WORKTREE_ADD_TIMEOUT_MS;
  const res = await runGitBounded(p.args, { cwd: p.cwd, budgetMs, gitCommand: p.internal?.gitCommand });
  if (res.killedByBudget) {
    const incomplete = await cleanupTimedOutAdd(p.cwd, p.target, p.snapshot, p.prRef);
    return { ok: false, res, timeoutMessage: `git worktree add timed out after ${budgetLabel(budgetMs)}${incomplete}` };
  }
  if (res.code === 0 && res.signal === null && !res.spawnError) return { ok: true };
  return { ok: false, res };
}

/**
 * Create a new worktree. Pure orchestration over `git worktree add` plus
 * the `.git/info/exclude` housekeeping.
 *
 * Returns a discriminated union with stable error codes so the route
 * handler can map straight to HTTP status without re-parsing stderr.
 */
export async function addWorktree(
  opts: AddWorktreeOptions,
  internal?: AddWorktreeInternal,
): Promise<AddWorktreeSuccess | AddWorktreeFailure> {
  const { cwd, base, newBranch, force } = opts;
  // B1r: every caller-supplied argument is validated before any git process starts. `path` is
  // optional (absent → derived default); `newBranch` absent → checkout mode.
  // See change: harden-git-terminal-plugin-boundaries.
  if (!isValidRefArg(base)) return invalidRef("base");
  if (newBranch !== undefined && !isValidRefArg(newBranch)) return invalidRef("newBranch");
  if (opts.path !== undefined && opts.path !== "" && !isValidRefArg(opts.path)) return invalidRef("path");
  // Checkout mode = no newBranch. `base` is the existing branch ref to
  // check out. See change: worktree-checkout-existing-branch.
  const checkoutMode = newBranch === undefined;
  // Resolve the MAIN checkout (D2). Proves repo-ness AND anchors the derived
  // path in one call: the condition is wider than the old `isGitRepo` +
  // `--git-common-dir` pair (a bare hub, a worktree of one, an unresolved
  // probe now refuse too) but the `not_a_repo` code is preserved.
  const repoRoot = await resolveMainPathAsync(cwd);
  if (!repoRoot) {
    return (await gitBinaryMissingAsync())
      ? { ok: false, error: "git_not_found", message: "git binary not found" }
      : { ok: false, error: "not_a_repo", message: "not a git repository" };
  }
  // Resolve the local branch name + commit-ish for checkout mode.
  //  - `base` is a local branch (`refs/heads/<base>` exists) → check it out
  //    directly; the branch keeps its full name (e.g. `feat/bar`).
  //  - otherwise `base` is a remote-tracking ref (`origin/foo`) → pass the
  //    BARE local name (`foo`) so git DWIM-creates a tracking branch.
  //    Passing `origin/foo` verbatim would yield a DETACHED HEAD, not a
  //    tracking branch, so the bare name is required to get the intended
  //    checkout. See change: worktree-checkout-existing-branch.
  const baseIsLocalBranch =
    checkoutMode && (await tryRunAsync(["git", "show-ref", "--verify", `refs/heads/${base}`], cwd)) !== undefined;
  const resolvedBranch = checkoutMode
    ? resolveCheckoutLocalName(base, baseIsLocalBranch)
    : newBranch;
  // In checkout mode the commit-ish handed to git is the resolved local
  // branch name (bare name triggers DWIM for remote-only refs); fork mode
  // forks from `base`.
  const checkoutCommitish = resolvedBranch;
  // The derived local name (`origin/-x` → `-x`) reaches git as a positional argument too.
  if (!isValidRefArg(resolvedBranch)) return invalidRef("derived branch name");
  // Derive worktree path when not supplied. Fork mode slugs the new
  // branch name; checkout mode slugs the local name of the base ref so
  // `origin/foo` lands at `.worktrees/foo`, not `.worktrees/origin-foo`.
  let worktreePath = opts.path;
  if (!worktreePath) {
    const slug = slugifyBranch(resolvedBranch);
    if (!slug) {
      return {
        ok: false,
        error: "git_failed",
        message: `cannot derive a filesystem-safe slug from branch name "${resolvedBranch}"`,
      };
    }
    worktreePath = path.join(repoRoot, ".worktrees", slug);
  }

  // git resolves a relative explicit `path` against `cwd`; so do the fs checks, the snapshot and the cleanup.
  const targetAbs = path.resolve(cwd, worktreePath);
  // Pre-flight: path must not exist (or must be empty).
  if (fs.existsSync(targetAbs)) {
    const isEmpty = (() => {
      try { return fs.readdirSync(targetAbs).length === 0; } catch { return false; }
    })();
    if (!isEmpty) {
      const orphanLikely = await computeOrphanLikely(cwd, worktreePath, repoRoot);
      return {
        ok: false,
        error: "path_exists",
        message: `target path already exists and is not empty: ${worktreePath}`,
        orphanLikely,
      };
    }
  }

  // Fork mode:     git worktree add -b <newBranch> <path> <base>
  // Checkout mode: git worktree add <path> <commit-ish>   (no -b)
  // ARGV form — no shell between the caller's values and git.
  const args = ["worktree", "add"];
  if (force) args.push("--force");
  if (!checkoutMode) args.push("-b", newBranch);
  args.push(worktreePath, checkoutMode ? checkoutCommitish : base);
  const snapshot = await takeAddSnapshot(cwd, targetAbs, { name: resolvedBranch, startRef: base });
  const added = await runBoundedWorktreeAdd({ cwd, args, target: targetAbs, snapshot, internal });
  if (!added.ok) {
    const { res } = added;
    if (added.timeoutMessage) {
      return { ok: false, error: "git_failed", message: added.timeoutMessage, stderr: res.stderr || undefined };
    }
    if (res.spawnError && await binaryMissingAtAsync(res.spawnError, cwd)) {
      // The resolved git binary could not be executed at all.
      return { ok: false, error: "git_not_found", message: "git binary not found", stderr: String(res.spawnError.message ?? "") };
    }
    const stderr = res.stderr || String(res.spawnError?.message ?? "");
    // Map common stderr patterns onto stable error codes. The exact
    // wording varies by git version; we match generously.
    if (/already used by worktree at|is already checked out at/i.test(stderr)) {
      // Enrich with the holding-worktree path when git exposes it, so the
      // UI can render a clear inline error pointing at the conflict.
      // See change: worktree-checkout-existing-branch.
      const held = stderr.match(/already used by worktree at '([^']+)'/i)?.[1];
      const message = held
        ? `branch is already checked out in another worktree at '${held}'`
        : "branch is already checked out in another worktree";
      return { ok: false, error: "branch_in_use", message, stderr };
    }
    if (/A branch named.*already exists|branch '.*' already exists/i.test(stderr)) {
      return { ok: false, error: "branch_exists", message: `branch "${resolvedBranch}" already exists`, stderr };
    }
    if (/invalid reference|unknown revision|not a valid object name/i.test(stderr)) {
      return { ok: false, error: "base_not_found", message: `base ref not found: ${base}`, stderr };
    }
    if (/'.*' already exists/i.test(stderr)) {
      const orphanLikely = await computeOrphanLikely(cwd, worktreePath, repoRoot);
      return { ok: false, error: "path_exists", message: `target path already exists: ${worktreePath}`, stderr, orphanLikely };
    }
    return { ok: false, error: "git_failed", message: "git worktree add failed", stderr };
  }

  // Append `.worktrees/` to .git/info/exclude (idempotent). ONLY do this
  // when we derived the path — if the user supplied an explicit `path`
  // they're opting out of the convention.
  let excludeAppended = false;
  if (!opts.path) {
    // Housekeeping anchor: `info/exclude` lives in the repository's COMMON
    // GIT DIR — NOT under the resolved main checkout (`<checkout>/.git` does
    // not exist for a submodule or `--separate-git-dir` checkout).
    // Non-fatal on null (spec, create step 5: the exclude-write SHALL NOT
    // fail the request) — the worktree already exists on disk; a failure
    // here must not strand an unreported orphan registration.
    const commonDir = await resolveCommonDirAbsAsync(cwd);
    if (!commonDir) {
      console.error("[git-worktree] unable to resolve git common-dir; skipping .git/info/exclude housekeeping");
    } else {
      const excludePath = path.join(commonDir, "info", "exclude");
      try {
        const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, "utf-8") : "";
        const result = ensureWorktreeExcludeLine(existing);
        if (result.appended) {
          fs.mkdirSync(path.dirname(excludePath), { recursive: true });
          fs.writeFileSync(excludePath, result.content);
          excludeAppended = true;
        }
      } catch (err) {
        // Non-fatal: the worktree is created; exclude write is housekeeping.
        console.error(`[git-worktree] failed to update .git/info/exclude:`, err);
      }
    }
  }

  // Rewrite the new worktree's `.pi/settings.json` so any relative
  // `packages[].source` paths resolve against the MAIN repo root instead
  // of the worktree's own root. Without this, a worktree of an older
  // branch loads pi packages (e.g. the dashboard bridge) from its own
  // stale sibling directory — missing features that ship in the main
  // repo's `feature/...` branch. Best-effort, non-fatal.
  // See change: add-worktree-spawn-dialog.
  rewriteWorktreePiSettings(worktreePath, repoRoot);

  return { ok: true, path: worktreePath, branch: resolvedBranch, excludeAppended };
}

/**
 * Rewrite `<worktreePath>/.pi/settings.json` so any relative
 * `packages[].source` becomes an absolute path against `mainRoot`.
 *
 * Idempotent and conservative:
 *   - If the file doesn't exist, do nothing (no template-fabrication).
 *   - If `packages` is absent or empty, do nothing.
 *   - Sources that are already absolute paths are left untouched.
 *   - Sources that look like URLs (`http://...`, `git+...`) or npm specs
 *     (no path separators / no `..`) are left untouched.
 *   - Only relative paths (`..`, `./...`, `../...`) are rewritten.
 *
 * Atomic write (write-to-tmp + rename).
 */
export function rewriteWorktreePiSettings(worktreePath: string, mainRoot: string): void {
  const settingsPath = path.join(worktreePath, ".pi", "settings.json");
  let raw: string;
  try {
    raw = fs.readFileSync(settingsPath, "utf-8");
  } catch {
    // No project settings in the worktree — nothing to rewrite.
    return;
  }
  let parsed: { packages?: Array<{ source?: string; [k: string]: unknown }>; [k: string]: unknown };
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`[git-worktree] worktree .pi/settings.json is malformed; skipping rewrite:`, err);
    return;
  }
  const packages = Array.isArray(parsed.packages) ? parsed.packages : [];
  if (packages.length === 0) return;
  let changed = false;
  for (const pkg of packages) {
    if (typeof pkg.source !== "string") continue;
    if (!isRelativePathSource(pkg.source)) continue;
    // Source resolves relative to the .pi directory by pi's convention
    // (i.e. `..` from `.pi/` is the project root). We want it to resolve
    // against the MAIN repo's `.pi/`, so we anchor against `<mainRoot>/.pi`.
    const anchorDir = path.join(mainRoot, ".pi");
    const absolute = path.resolve(anchorDir, pkg.source);
    pkg.source = absolute;
    changed = true;
  }
  if (!changed) return;
  try {
    const tmpPath = settingsPath + ".tmp";
    fs.writeFileSync(tmpPath, JSON.stringify(parsed, null, 2) + "\n");
    fs.renameSync(tmpPath, settingsPath);
  } catch (err) {
    console.error(`[git-worktree] failed to write rewritten .pi/settings.json:`, err);
  }
}

/**
 * True when `source` is a relative filesystem path (`..`, `./...`,
 * `../...`, or a bare relative segment). Absolute paths, URLs, and npm
 * package specs are NOT considered relative.
 */
function isRelativePathSource(source: string): boolean {
  if (source.length === 0) return false;
  if (path.isAbsolute(source)) return false;
  // URL-like: http(s)://, git+ssh://, file://, ssh://, etc. Match any
  // scheme made of [a-z0-9+.-] followed by `://`.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) return false;
  // Scoped npm package: `@scope/name`. Stays untouched.
  if (/^@[^/\\]+\/[^/\\]+$/.test(source)) return false;
  if (source.startsWith(".") || source.startsWith("..")) return true;
  // A bare name (e.g. "foo") could be an npm package spec or a relative
  // directory. We conservatively treat path-separator-bearing names as
  // relative paths; pure single segments as npm.
  return source.includes("/") || source.includes("\\");
}

// ── Worktree lifecycle (remove / merge / push / pr) ─────────────────────────
// See change: add-worktree-lifecycle-actions.

import {
  type BranchDeleteCode,
  type MergeCode,
  mapBranchDeleteStderr,
  mapMergeStderr,
  mapPrStderr,
  mapPushStderr,
  mapRemoveStderr,
  type PrCode,
  type PushCode,
  parsePrUrl,
  parseShortstat,
  type RemoveCode,
} from "./git-worktree-lifecycle.js";

export interface LifecycleSuccess<T = unknown> {
  ok: true;
  data?: T;
}
export interface LifecycleFailure<C extends string = string> {
  ok: false;
  code: C;
  stderr?: string;
}

/**
 * Absolute common git dir for `cwd`, or `null`. Housekeeping-only anchor
 * (the `info/exclude` write) — the AUTHORIZATION anchor is
 * `resolveMainPath`.
 */
export function resolveCommonDirAbs(cwd: string): string | null {
  const raw = tryRun(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd);
  if (!raw) return null;
  return path.isAbsolute(raw) ? raw : path.resolve(cwd, raw);
}

/** Async twin of `resolveCommonDirAbs` (route path: `repoLockKeyAsync`, add snapshots). */
export async function resolveCommonDirAbsAsync(cwd: string): Promise<string | null> {
  const raw = await tryRunAsync(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd);
  if (!raw) return null;
  return path.isAbsolute(raw) ? raw : path.resolve(cwd, raw);
}

/**
 * Request-budget timeout for checkout-root resolution. A request-path guard
 * must not inherit the recipes' batch-job budget (15s per probe) — on a hung
 * filesystem that is a multi-minute synchronous stall. Same value
 * `kb-routes` uses for its request-path `checkoutRoots` call. Exported so
 * the routes' classification guard shares ONE budget with this wrapper and
 * the two cannot drift.
 * See change: apply-checkout-root-to-worktree-ops (D7).
 */
export const CHECKOUT_ROOTS_TIMEOUT_MS = 400;

/**
 * Resolve the main checkout for any `cwd`: a thin wrapper over
 * `checkoutRoots({ cwd, timeout: 400 })?.mainCheckout`, plus the consumer-side
 * `.git`-segment rejection (`hasGitPathSegment`) the resolver deliberately
 * leaves to consumers. Returns `null` when the cwd isn't a git work tree, the
 * repo has no main checkout (bare hub / worktree of one), or the resolved
 * main checkout carries a `.git` path COMPONENT (user-controlled
 * `core.worktree` pointing inside a git dir — never a checkout anchor).
 *
 * This REPLACES the `dirname(git rev-parse --git-common-dir)` derivation,
 * which was wrong whenever the git dir sits outside its checkout (submodule,
 * worktree-of-submodule, `--separate-git-dir`) and named a bare hub's PARENT
 * as the main checkout.
 * See change: apply-checkout-root-to-worktree-ops (D1).
 */
export function resolveMainPath(cwd: string): string | null {
  const roots = checkoutRoots({ cwd, timeout: CHECKOUT_ROOTS_TIMEOUT_MS });
  const main = roots?.mainCheckout ?? null;
  if (main === null) return null;
  if (hasGitPathSegment(main)) return null;
  return main;
}

/** Async twin of `resolveMainPath` (same `.git`-segment rejection) for the route path. */
export async function resolveMainPathAsync(cwd: string): Promise<string | null> {
  const roots = await checkoutRootsAsync({ cwd, timeout: CHECKOUT_ROOTS_TIMEOUT_MS });
  const main = roots?.mainCheckout ?? null;
  if (main === null) return null;
  if (hasGitPathSegment(main)) return null;
  return main;
}

/**
 * Resolve the directory that holds config (`.pi/settings.json`) for `cwd`,
 * without assuming git. Used only by the worktree init-status / init routes
 * so a declared hook is readable in a non-git directory.
 *
 * - git repo / worktree → `resolveMainPath(cwd)` (unchanged; may be `null` for a
 *   degenerate git state). A git dir is NEVER treated as its own config root —
 *   the non-git `cwd/.pi` branch is reachable only when `isGitRepo` is false.
 * - non-git dir with `.pi/settings.json` → `cwd` itself (no upward walk).
 * - non-git dir without it → `null`.
 *
 * See change: support-non-git-init-hook.
 */
export function resolveConfigRoot(cwd: string): string | null {
  // One probe call decides both questions (D5) — the `isGitRepo` probe is
  // gone. A non-null result means the cwd IS inside a repository, so the
  // answer is `mainCheckout` even when that is `null`: a bare hub has no
  // config root and does NOT fall through to the non-git branch (today
  // `isGitRepo` is false inside a bare repo, so it could adopt
  // `<bare>/.pi/settings.json`). A null RESULT means not a repository.
  const roots = checkoutRoots({ cwd, timeout: CHECKOUT_ROOTS_TIMEOUT_MS });
  if (roots) return roots.mainCheckout;
  return fs.existsSync(path.join(cwd, ".pi", "settings.json")) ? cwd : null;
}

/** Async twin of `resolveConfigRoot` for the init-status / init routes. */
export async function resolveConfigRootAsync(cwd: string): Promise<string | null> {
  const roots = await checkoutRootsAsync({ cwd, timeout: CHECKOUT_ROOTS_TIMEOUT_MS });
  if (roots) return roots.mainCheckout;
  return fs.existsSync(path.join(cwd, ".pi", "settings.json")) ? cwd : null;
}

/**
 * Verdict of the removal guard (D3): a boolean would have to collapse the two
 * refusal reasons — "this is the main checkout" and "the anchor could not be
 * resolved" — which are different messages to a user and different truths
 * about the state.
 */
export type WorktreeRemovalVerdict = "main" | "removable" | "unresolved";

/**
 * Classify whether `cwd` may be removed, from the resolver's own signals —
 * never a path-equality guess. `unresolved` REFUSES: an inconclusive probe is
 * a refusal (`main_checkout_unresolved`), never "not main, proceed".
 *
 * | resolver result                                   | verdict      |
 * |---------------------------------------------------|--------------|
 * | `null` (probe failure / non-repo)                 | `unresolved` |
 * | `isLinkedWorktree === false`                      | `main`       |
 * | linked, `thisCheckout === null`                   | `unresolved` |
 * | linked, `mainCheckout === null`                   | `unresolved` |
 * | linked, `mainCheckout` has a `.git` segment        | `unresolved` |
 * | linked, plausible `mainCheckout`                  | `removable`  |
 *
 * `isLinkedWorktree === false` covers the main checkout AND every
 * non-worktree repo state — a subdirectory of the main checkout, a submodule,
 * a `--separate-git-dir` checkout, a bare repo — all `main`, all refused.
 *
 * The `thisCheckout === null` row is NOT redundant with the
 * `mainCheckout === null` row: the resolver can return a plausible
 * `mainCheckout` while `--show-toplevel` failed or timed out — fail closed.
 *
 * See change: apply-checkout-root-to-worktree-ops (D3).
 */
export function classifyWorktreeRemoval(roots: GitCheckoutRoots | null): WorktreeRemovalVerdict {
  if (!roots) return "unresolved";
  if (!roots.isLinkedWorktree) return "main";
  if (roots.thisCheckout === null) return "unresolved";
  if (roots.mainCheckout === null) return "unresolved";
  if (hasGitPathSegment(roots.mainCheckout)) return "unresolved";
  return "removable";
}

/**
 * Guarded residual-dir sweep. Deletes a leftover physical directory at a
 * removed worktree path ONLY when every safety condition holds:
 *   - the path exists on disk (else no-op → `false`);
 *   - its resolved realpath is strictly INSIDE `<mainPath>/.worktrees/`
 *     (symlink-resolved via the parent dir + basename, so a symlinked
 *     `.worktrees/<name>` pointing outside cannot escape the subtree);
 *   - it is not the `.worktrees/` root itself and never the main checkout.
 *
 * Returns `true` when a directory was removed, `false` on any refusal or
 * no-op. Destructive by design — the guard is the core safety control.
 * See change: sweep-worktree-residual-on-remove.
 */
export function sweepResidualWorktreeDir(mainPath: string, cwd: string): boolean {
  if (!fs.existsSync(cwd)) return false;
  const worktreesRoot = path.join(mainPath, ".worktrees");
  // Resolve symlinks. The target may itself be a symlink, so resolve its
  // PARENT dir (real) + append the basename, then realpath the whole thing
  // when it resolves to a real entry. This defeats a symlinked leaf that
  // points outside the subtree.
  let realTarget: string;
  let realRoot: string;
  try {
    realTarget = fs.realpathSync(cwd);
    if (!fs.existsSync(worktreesRoot)) return false;
    realRoot = fs.realpathSync(worktreesRoot);
  } catch {
    return false;
  }
  const realMain = (() => {
    try { return fs.realpathSync(mainPath); } catch { return path.resolve(mainPath); }
  })();
  // Never the main checkout, never the .worktrees root.
  if (realTarget === realMain || realTarget === realRoot) return false;
  // Must be strictly inside the .worktrees/ subtree.
  const rootWithSep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  if (!realTarget.startsWith(rootWithSep)) return false;
  try {
    fs.rmSync(realTarget, { recursive: true, force: true });
  } catch {
    return false;
  }
  return true;
}

/**
 * `git worktree remove [--force] <cwd>` invoked from the parent repo.
 * Stderr is mapped to a stable code.
 *
 * On git-confirmed removal, sweeps any residual physical directory that
 * survives at the worktree path (a kb husk recreated during removal) —
 * hard-guarded to the parent repo's `.worktrees/` subtree. Never runs on a
 * git failure. See change: sweep-worktree-residual-on-remove.
 */
export async function removeWorktree(opts: {
  cwd: string;
  force?: boolean;
  /** Also `git branch -d <branch>` after a successful removal (never `-D`). */
  deleteBranch?: boolean;
  /**
   * Pre-resolved main checkout — the threaded single resolution (D7): the
   * route classifies once and threads the anchor here, so one request costs
   * ONE resolution. When omitted the function resolves itself (direct
   * callers). The `not_a_worktree` branch is a defence-in-depth backstop —
   * unreachable once the route classifies first, whose codes are the
   * truthful ones.
   */
  mainPath?: string;
}): Promise<
  | LifecycleSuccess<{ removed: true; branchDeleted: boolean; branchDeleteCode?: BranchDeleteCode }>
  | LifecycleFailure<RemoveCode>
> {
  const { cwd, force, deleteBranch } = opts;
  const mainPath = opts.mainPath ?? await resolveMainPathAsync(cwd);
  if (!mainPath) return { ok: false, code: "not_a_worktree" };
  // Capture the branch BEFORE removal — it is unrecoverable afterwards.
  const branch = deleteBranch ? await branchOfWorktree(mainPath, cwd) : null;
  const args = ["worktree", "remove"];
  if (force) args.push("--force");
  args.push(cwd);
  try {
    // ARGV form, never a shell string. `cwd` is caller-supplied (and the batch
    // endpoint accepts up to 50 of them per request) — a path containing `&`
    // must never be re-parsed by a shell interpreter on any platform.
    await execRaw("git", args, mainPath);
  } catch (err: any) {
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return { ok: false, code: mapRemoveStderr(stderr), stderr };
  }
  // Belt-and-suspenders: git reported success but a live kb handle may have
  // recreated the dir. Sweep it, guarded to `.worktrees/`.
  sweepResidualWorktreeDir(mainPath, cwd);
  if (!deleteBranch) return { ok: true, data: { removed: true, branchDeleted: false } };
  if (branch == null) {
    return { ok: true, data: { removed: true, branchDeleted: false, branchDeleteCode: "no_branch" } };
  }
  try {
    // ARGV form, never a shell string: a valid branch name containing `&`
    // must never reach a shell interpreter on any platform.
    await execRaw("git", ["branch", "-d", branch], mainPath);
  } catch (err: any) {
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return {
      ok: true,
      data: { removed: true, branchDeleted: false, branchDeleteCode: mapBranchDeleteStderr(stderr) },
    };
  }
  return { ok: true, data: { removed: true, branchDeleted: true, branchDeleteCode: "deleted" } };
}

/**
 * Branch checked out in the worktree at `cwd`, per the main worktree's
 * porcelain registration. `null` for detached / bare / unregistered entries.
 */
async function branchOfWorktree(mainPath: string, cwd: string): Promise<string | null> {
  try {
    // ARGV form, no shell — nothing here needs one.
    const stdout = await execRaw("git", ["worktree", "list", "--porcelain"], mainPath);
    const target = path.resolve(cwd);
    for (const entry of parsePorcelainWorktrees(String(stdout))) {
      if (path.resolve(entry.path) === target) return entry.branch;
    }
  } catch {
    // fall through — treated as no_branch
  }
  return null;
}

const BASE_FALLBACKS = ["develop", "main", "master"] as const;

/**
 * Resolve the base ref for a merge: prefer the explicit `gitWorktreeBase`,
 * else first match in `develop|main|master` (local then `origin/`).
 */
export function resolveDefaultBase(
  cwd: string,
  hint?: string,
): string | null {
  try {
    return resolveDefaultBaseStrict(cwd, hint);
  } catch (err) {
    if (err instanceof GitMissingError) return null;
    throw err;
  }
}

/** `resolveDefaultBase` that throws `GitMissingError` instead of swallowing a missing binary. */
function resolveDefaultBaseStrict(cwd: string, hint?: string): string | null {
  // B1r: a stored hint is untrusted (WS-supplied) — an option-like hint is ignored, never passed to git.
  if (isValidRefArg(hint) && tryRunStrict(["git", "rev-parse", "--verify", hint], cwd)) return hint;
  for (const name of BASE_FALLBACKS) {
    if (tryRunStrict(["git", "rev-parse", "--verify", `refs/heads/${name}`], cwd)) return name;
  }
  for (const name of BASE_FALLBACKS) {
    if (tryRunStrict(["git", "rev-parse", "--verify", `refs/remotes/origin/${name}`], cwd)) {
      return `origin/${name}`;
    }
  }
  return null;
}

/** Async twin of `resolveDefaultBase` for the route path. */
export async function resolveDefaultBaseAsync(cwd: string, hint?: string): Promise<string | null> {
  try {
    return await resolveDefaultBaseStrictAsync(cwd, hint);
  } catch (err) {
    if (err instanceof GitMissingError) return null;
    throw err;
  }
}

/** Async `resolveDefaultBaseStrict`: throws `GitMissingError` instead of swallowing a missing binary. */
async function resolveDefaultBaseStrictAsync(cwd: string, hint?: string): Promise<string | null> {
  if (isValidRefArg(hint) && (await tryRunStrictAsync(["git", "rev-parse", "--verify", hint], cwd))) return hint;
  for (const name of BASE_FALLBACKS) {
    if (await tryRunStrictAsync(["git", "rev-parse", "--verify", `refs/heads/${name}`], cwd)) return name;
  }
  for (const name of BASE_FALLBACKS) {
    if (await tryRunStrictAsync(["git", "rev-parse", "--verify", `refs/remotes/origin/${name}`], cwd)) {
      return `origin/${name}`;
    }
  }
  return null;
}

/**
 * Resolve the PR base for `gh pr create`. Differs from `resolveDefaultBase`
 * in two ways:
 *   1. The hint MUST exist on `origin/` (`refs/remotes/origin/<hint>`).
 *      `gh pr create` needs the base to be a remote branch — a local-only
 *      hint (e.g. a feature branch the worktree forked from but that was
 *      never pushed) is rejected here and the chain falls through to the
 *      `develop|main|master` fallbacks on `origin/`.
 *   2. Returns the bare branch name (no `origin/` prefix), since `gh` wants
 *      `--base <name>` not `--base origin/<name>`.
 *
 * See change: add-worktree-lifecycle-actions.
 */
export async function resolveRemoteBaseAsync(cwd: string, hint?: string): Promise<string | null> {
  try {
    return await resolveRemoteBaseStrictAsync(cwd, hint);
  } catch (err) {
    if (err instanceof GitMissingError) return null;
    throw err;
  }
}

/** Async `resolveRemoteBaseStrict`: throws `GitMissingError` instead of swallowing a missing binary. */
async function resolveRemoteBaseStrictAsync(cwd: string, hint?: string): Promise<string | null> {
  const stripOrigin = (n: string) => n.replace(/^origin\//, "");
  const hintBare = isValidRefArg(hint) ? stripOrigin(hint) : undefined;
  if (isValidRefArg(hintBare) && (await tryRunStrictAsync(["git", "rev-parse", "--verify", `refs/remotes/origin/${hintBare}`], cwd))) {
    return hintBare;
  }
  for (const name of BASE_FALLBACKS) {
    if (await tryRunStrictAsync(["git", "rev-parse", "--verify", `refs/remotes/origin/${name}`], cwd)) {
      return name;
    }
  }
  return null;
}

/**
 * Merge the worktree's current branch into its base ref. Refuses when
 * the main checkout is dirty; aborts the merge on conflict.
 *
 * Steps (all in `mainPath`):
 *   1. `git status --porcelain` (empty => clean)
 *   2. `git checkout <base>`
 *   3. `git merge --no-ff <branch>`
 *   4. Optional `git branch -d <branch>`
 */
async function mergeWorktreeImpl(opts: {
  cwd: string;
  baseHint?: string;
  deleteBranch?: boolean;
}): Promise<LifecycleSuccess<{ mergeSha: string; branchDeleted: boolean }> | LifecycleFailure<MergeCode | "dirty_main">> {
  const { cwd, baseHint, deleteBranch } = opts;
  const mainPath = await resolveMainPathAsync(cwd);
  // D2: an unresolvable checkout is a REFUSAL (4xx), not a server error —
  // the old `git_failed` mapped to HTTP 500.
  if (!mainPath) {
    return (await gitBinaryMissingAsync())
      ? { ok: false, code: "git_not_found" }
      : { ok: false, code: "not_a_worktree" };
  }
  const branch = await tryRunStrictAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (!branch || branch === "HEAD") {
    return { ok: false, code: "git_failed", stderr: "worktree is in a detached HEAD state" };
  }
  const base = await resolveDefaultBaseStrictAsync(mainPath, baseHint);
  if (!base) return { ok: false, code: "base_not_found" };

  // 1. Main must be clean.
  const porcelain = await tryRunStrictAsync(["git", "status", "--porcelain"], mainPath);
  // Fail closed: an UNREADABLE status is not a clean checkout.
  if (porcelain === undefined) {
    return { ok: false, code: "git_failed", stderr: "could not read the main checkout status" };
  }
  if (porcelain.length > 0) {
    return { ok: false, code: "dirty_main" as any, stderr: porcelain };
  }

  // 2. Checkout base in main.
  try {
    await execRaw("git", ["checkout", base], mainPath);
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, mainPath)) return { ok: false, code: "git_not_found", stderr: String(err?.message ?? "") };
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return { ok: false, code: mapMergeStderr(stderr), stderr };
  }

  // 3. Merge --no-ff.
  try {
    await execRaw("git", ["merge", "--no-ff", branch], mainPath);
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, mainPath)) return { ok: false, code: "git_not_found", stderr: String(err?.message ?? "") };
    // git writes conflict notices to BOTH stdout ("CONFLICT (content)...")
    // AND stderr ("Automatic merge failed..."). Concatenate so the mapper
    // sees all of it; empty strings are harmless.
    const stderrRaw = [err?.stderr, err?.stdout, err?.message]
      .map((v) => (v == null ? "" : String(v)))
      .filter((s) => s.length > 0)
      .join("\n");
    const code = mapMergeStderr(stderrRaw);
    if (code === "merge_conflict") {
      // Best-effort abort to leave main on `base` in a clean state.
      await tryRunAsync(["git", "merge", "--abort"], mainPath);
    }
    return { ok: false, code, stderr: stderrRaw };
  }

  const mergeSha = await tryRunAsync(["git", "rev-parse", "--short", "HEAD"], mainPath) ?? "";

  let branchDeleted = false;
  if (deleteBranch) {
    try {
      await execRaw("git", ["branch", "-d", branch], mainPath);
      branchDeleted = true;
    } catch {
      // Refuse to escalate to -D — the spec explicitly forbids it.
      branchDeleted = false;
    }
  }

  return { ok: true, data: { mergeSha, branchDeleted } };
}

/**
 * Five-line `git diff --stat <base>..<branch>` plus shortstat numbers,
 * for the merge confirm dialog.
 */
async function worktreeDiffStatImpl(opts: {
  cwd: string;
  baseHint?: string;
}): Promise<LifecycleSuccess<{ summary: string; filesChanged: number; insertions: number; deletions: number; base: string; branch: string }> | LifecycleFailure<MergeCode>> {
  const { cwd, baseHint } = opts;
  const mainPath = await resolveMainPathAsync(cwd);
  if (!mainPath) {
    return (await gitBinaryMissingAsync())
      ? { ok: false, code: "git_not_found" }
      : { ok: false, code: "not_a_worktree" };
  }
  const branch = await tryRunStrictAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (!branch || branch === "HEAD") return { ok: false, code: "git_failed" };
  const base = await resolveDefaultBaseStrictAsync(mainPath, baseHint);
  if (!base) return { ok: false, code: "base_not_found" };
  let stat: string;
  try {
    stat = await execRaw("git", ["diff", "--stat", `${base}..${branch}`], cwd);
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, cwd)) return { ok: false, code: "git_not_found", stderr: String(err?.message ?? "") };
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return { ok: false, code: mapMergeStderr(stderr), stderr };
  }
  const lines = stat.split("\n").filter((l) => l.length > 0);
  const summary = lines.slice(0, 5).join("\n");
  const shortstatLine = lines[lines.length - 1] ?? "";
  const { filesChanged, insertions, deletions } = parseShortstat(shortstatLine);
  return {
    ok: true,
    data: { summary, filesChanged, insertions, deletions, base, branch },
  };
}

/**
 * `git push [-u] origin <branch>` from the worktree.
 */
async function pushBranchImpl(opts: {
  cwd: string;
  setUpstream?: boolean;
  /** Branch already captured by the caller (`createPullRequest`): pushed as-is, HEAD is NOT re-read. */
  branch?: string;
}): Promise<LifecycleSuccess<{ pushed: true }> | LifecycleFailure<PushCode>> {
  const { cwd, setUpstream = true } = opts;
  if (opts.branch !== undefined && !isValidRefArg(opts.branch)) {
    return { ok: false, code: "git_failed", stderr: "invalid branch" };
  }
  const branch = opts.branch ?? (await tryRunStrictAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd));
  if (!branch || branch === "HEAD") {
    return { ok: false, code: "git_failed", stderr: "detached HEAD" };
  }
  // Detect missing remote up-front for a clean error.
  const remoteExists = await tryRunStrictAsync(["git", "remote", "get-url", "origin"], cwd);
  if (!remoteExists) return { ok: false, code: "no_remote" };
  const args = ["push"];
  if (setUpstream) args.push("-u");
  args.push("origin", branch);
  try {
    await execRaw("git", args, cwd, { ...process.env, GIT_TERMINAL_PROMPT: "0" });
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, cwd)) return { ok: false, code: "git_not_found", stderr: String(err?.message ?? "") };
    const stderr = String(err?.stderr ?? err?.message ?? "");
    return { ok: false, code: mapPushStderr(stderr), stderr };
  }
  return { ok: true, data: { pushed: true } };
}

/**
 * Open a GitHub pull request via `gh pr create`. When the branch has
 * no upstream, push first. Caller is expected to have resolved `gh`
 * via the tool registry (we accept the path here).
 */
async function createPullRequestImpl(opts: {
  cwd: string;
  ghPath: string;
  title?: string;
  body?: string;
  baseHint?: string;
}): Promise<LifecycleSuccess<{ url: string; pushed: boolean }> | LifecycleFailure<PrCode | PushCode | "pushed_but_pr_failed" | "gh_not_found">> {
  const { cwd, ghPath, title, body, baseHint } = opts;
  const branch = await tryRunStrictAsync(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (!branch || branch === "HEAD") {
    return { ok: false, code: "git_failed", stderr: "detached HEAD" };
  }
  const upstream = await tryRunStrictAsync(["git", "rev-parse", "--abbrev-ref", `${branch}@{upstream}`], cwd);
  let pushed = false;
  if (!upstream) {
    // Push the branch captured above (`--head` uses it too): the async probes yield, so HEAD may have moved.
    const pushResult = await pushBranch({ cwd, setUpstream: true, branch });
    if (!pushResult.ok) return pushResult;
    pushed = true;
  }
  // D2: the old `const mainPath = resolveMainPath(cwd)` here was DEAD (never
  // read) — deleted, not converted. `gh pr create` runs in `cwd` and needs no
  // main checkout; refusing on an unresolvable one would newly break PR
  // creation from a worktree of a bare hub, which works today. Same for
  // `pushBranch`, which never resolved a main checkout.
  // Resolve base AGAINST `origin/` because `gh pr create` needs a remote
  // branch (it diffs origin/<base>..<head> to populate --fill or to
  // validate the PR). Falls back to `origin/{develop,main,master}` when
  // the session's `gitWorktreeBase` hint is a local-only branch.
  const base = await resolveRemoteBaseStrictAsync(cwd, baseHint);
  if (!base) return { ok: false, code: "base_not_found", stderr: `no base branch found on origin (tried hint=${baseHint ?? "<none>"} + ${BASE_FALLBACKS.join("|")})` };
  const args = [ghPath, "pr", "create", "--base", base, "--head", branch];
  // Derive an explicit title when none supplied. Using `--fill` requires
  // the remote base ref to be locally up-to-date so gh can compute the
  // diff; on freshly-pushed branches that's often not true and --fill
  // explodes with "could not compute title or body defaults: failed to
  // run git: fatal: ambiguous argument ...". Falling back to the latest
  // commit subject (or branch name) side-steps the dependency on origin.
  const resolvedTitle = title ?? (await deriveDefaultPrTitle(cwd, branch));
  args.push("--title", resolvedTitle);
  args.push("--body", body ?? "");
  let stdout: string;
  try {
    // args[0] is the caller-injected absolute gh path — never the bare "gh",
    // never a shell string.
    stdout = await execRaw(args[0], args.slice(1), cwd, { ...process.env, GH_PROMPT_DISABLED: "1" });
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, cwd)) {
      // The resolved gh binary could not be executed at all — the dedicated
      // code beats the stderr mapper (specific cause wins).
      return { ok: false, code: "gh_not_found", stderr: String(err?.message ?? "") };
    }
    // gh writes the error to BOTH stdout and stderr in many failure
    // modes (e.g. "could not compute title or body defaults" lands on
    // stdout). Concatenate so the mapper sees all of it.
    const stderr = [err?.stderr, err?.stdout, err?.message]
      .map((v) => (v == null ? "" : String(v)))
      .filter((s) => s.length > 0)
      .join("\n");
    const code = mapPrStderr(stderr);
    if (pushed) {
      return { ok: false, code: "pushed_but_pr_failed", stderr };
    }
    return { ok: false, code, stderr };
  }
  const url = parsePrUrl(stdout);
  if (!url) {
    return { ok: false, code: "git_failed", stderr: stdout };
  }
  return { ok: true, data: { url, pushed } };
}

/**
 * Default PR title when the caller doesn't supply one. Prefers the
 * latest commit subject on `branch`; falls back to the branch name.
 * Trimmed and truncated to 72 chars (conventional PR title limit).
 */
async function deriveDefaultPrTitle(cwd: string, branch: string): Promise<string> {
  const subject = await tryRunAsync(["git", "log", "-1", "--format=%s", branch], cwd);
  const candidate = (subject && subject.length > 0) ? subject : branch;
  return candidate.slice(0, 72);
}

/** Pop the most recent stash. */
export async function stashPop(cwd: string): Promise<StashPopResult> {
  // Check if there are stash entries
  const stashList = await tryRunAsync(["git", "stash", "list"], cwd);
  if (!stashList) {
    throw new Error("no stash entries");
  }

  try {
    await runAsync(["git", "stash", "pop"], cwd);
    return { conflicts: false };
  } catch (err: any) {
    // git stash pop exits non-zero on conflicts but still applies
    const msg: string = [err.stdout, err.stderr, err.message].filter(Boolean).join("\n");
    if (msg.includes("CONFLICT") || msg.includes("conflict") || msg.includes("Merge conflict")) {
      return { conflicts: true };
    }
    throw err;
  }
}

// ── orphan-path detection + cleanup (change: openspec-worktree-spawn-button) ──

/**
 * Internal helper: returns `true` when `worktreePath` exists on disk but
 * is NOT a registered worktree of the repo at `cwd`. Used to populate the
 * `orphanLikely` field on `addWorktree`'s `path_exists` error envelope.
 *
 * Returns `false` on any error (defensive — if we can't compute, don't
 * promise the user a Clean-up affordance).
 *
 * See change: openspec-worktree-spawn-button.
 */
async function computeOrphanLikely(cwd: string, worktreePath: string, mainPath?: string | null): Promise<boolean> {
  try {
    // D7: the caller has already resolved this cwd — thread the anchor so
    // this request never resolves the same cwd twice.
    const list = await listWorktreesAsync(cwd, { mainPath });
    return isOrphanWorktreePath({
      path: worktreePath,
      worktreeList: list,
      exists: (p: string) => fs.existsSync(p),
    });
  } catch {
    return false;
  }
}

export type OrphanCleanupError =
  | "invalid_ref"
  | "outside_repo"
  | "not_a_directory"
  | "not_orphan"
  | "looks_like_worktree"
  | "too_many_files"
  | "file_too_large"
  | "fs_failed";

export interface OrphanCleanupSuccess {
  ok: true;
}

export interface OrphanCleanupFailure {
  ok: false;
  error: OrphanCleanupError;
  message: string;
}

export interface OrphanCleanupOptions {
  /** Cwd of the parent repo (used to resolve repo root + worktree list). */
  cwd: string;
  /** Absolute path of the orphan directory to delete. */
  path: string;
  /** Maximum file count allowed in the orphan dir. Default 20. */
  maxFiles?: number;
  /** Maximum per-file size in bytes. Default 1 MB. */
  maxFileSize?: number;
}

/**
 * Conservatively delete an orphan worktree-path directory. This unblocks
 * `addWorktree` when a previous failed attempt left a non-empty dir at
 * the target path — git's worktree list doesn't know about it (so the
 * dialog's existing-worktree list never shows it), but the fs-level
 * collision check blocks creation.
 *
 * Refuses (with a stable error code) unless EVERY guard passes:
 *  - `path` is inside `cwd` (anti-traversal)
 *  - `path` exists and is a directory
 *  - `path` is NOT in `git worktree list --porcelain` for `cwd`
 *  - `path` does NOT contain a top-level `.git` entry (file or directory)
 *  - file count is ≤ `maxFiles` (default 20)
 *  - no file exceeds `maxFileSize` (default 1 MB)
 *
 * On pass: `fs.rmSync(path, {recursive: true, force: true})`.
 *
 * See change: openspec-worktree-spawn-button.
 */
export async function orphanCleanup(
  opts: OrphanCleanupOptions,
): Promise<OrphanCleanupSuccess | OrphanCleanupFailure> {
  const { cwd } = opts;
  const targetPath = opts.path;
  const maxFiles = opts.maxFiles ?? 20;
  const maxFileSize = opts.maxFileSize ?? 1_048_576; // 1 MB

  // B1r: an option-like / control-character path is refused before anything touches git or the fs.
  if (!isValidRefArg(targetPath)) {
    return { ok: false, error: "invalid_ref", message: "invalid path" };
  }

  // ── (i) Resolve the anchor: the RESOLVED main checkout (D6) — an orphan
  // can be cleaned from any worktree of the repo. `null` is a refusal.
  const repoRoot = await resolveMainPathAsync(cwd);
  if (!repoRoot) {
    return { ok: false, error: "outside_repo", message: "cwd is not inside a git repository" };
  }

  // ── (ii) Logical containment: `targetPath` MUST be inside repoRoot. We
  // resolve both and compare prefixes (with separator) to avoid `/repo`
  // matching `/repository`.
  const absTarget = path.resolve(targetPath);
  const absRoot = path.resolve(repoRoot);
  const rootWithSep = absRoot.endsWith(path.sep) ? absRoot : absRoot + path.sep;
  if (absTarget !== absRoot && !absTarget.startsWith(rootWithSep)) {
    return { ok: false, error: "outside_repo", message: `path is not inside repo root: ${absTarget}` };
  }

  // ── (iii) Existence check BEFORE realpath: `realpathSync` throws ENOENT on
  // a missing path and would otherwise convert a clean `not_a_directory`
  // refusal into an unspecified error. Pinned order (D6).
  let stat;
  try {
    stat = fs.statSync(absTarget);
  } catch {
    return { ok: false, error: "not_a_directory", message: `path does not exist: ${absTarget}` };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: "not_a_directory", message: `path is not a directory: ${absTarget}` };
  }

  // ── (iv) Realpath BOTH sides and re-apply containment (D6, matching the
  // sibling `sweepResidualWorktreeDir`): a symlink inside the repo root that
  // points OUTSIDE it must not pass containment. A realpath ENOENT here is a
  // TOCTOU race (target deleted between (iii) and now) → `not_a_directory`;
  // any other realpath failure (EACCES, ELOOP) is a failure to read, never a
  // pass → `fs_failed`.
  let realTarget: string;
  let realRoot: string;
  try {
    realTarget = fs.realpathSync(absTarget);
    realRoot = fs.realpathSync(absRoot);
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      return { ok: false, error: "not_a_directory", message: `path disappeared: ${absTarget}` };
    }
    return { ok: false, error: "fs_failed", message: `failed to resolve path: ${err?.message ?? String(err)}` };
  }
  const realRootWithSep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  if (realTarget !== realRoot && !realTarget.startsWith(realRootWithSep)) {
    return { ok: false, error: "outside_repo", message: `path resolves outside repo root: ${absTarget}` };
  }

  // ── (v) The remaining guards IN THEIR EXISTING RELATIVE ORDER (D6): an
  // input matching several keeps the code it returns today. Every guard from
  // here on — and the delete — operates on `realTarget` (the path that was
  // just containment-validated): an ancestor symlink repointed after (iv)
  // must not relocate what the guards inspected away from what gets deleted.

  // Must NOT be a registered worktree.
  let isOrphan = false;
  try {
    // D7: the anchor is already resolved — thread it so this request does
    // not resolve the same cwd a second time.
    const list = await listWorktreesAsync(cwd, { mainPath: repoRoot });
    isOrphan = isOrphanWorktreePath({
      path: realTarget,
      worktreeList: list,
      exists: () => true, // we already confirmed via statSync above
    });
  } catch {
    return { ok: false, error: "fs_failed", message: "failed to list worktrees" };
  }
  if (!isOrphan) {
    return { ok: false, error: "not_orphan", message: `path is a registered worktree: ${realTarget}` };
  }

  // Must NOT contain a top-level `.git` entry of any kind.
  let topEntries: fs.Dirent[];
  try {
    topEntries = fs.readdirSync(realTarget, { withFileTypes: true });
  } catch {
    return { ok: false, error: "fs_failed", message: "failed to read directory" };
  }
  if (topEntries.some((e) => e.name === ".git")) {
    return { ok: false, error: "looks_like_worktree", message: "directory contains a .git entry; refuse to delete" };
  }

  // Walk the tree: count files + check each file size. Bound by maxFiles.
  // We do this recursively so a sneaky `subdir/big.bin` is also caught.
  let fileCount = 0;
  const stack: string[] = [realTarget];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return { ok: false, error: "fs_failed", message: `failed to read ${dir}` };
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(full);
        continue;
      }
      fileCount += 1;
      if (fileCount > maxFiles) {
        return { ok: false, error: "too_many_files", message: `directory contains more than ${maxFiles} files` };
      }
      try {
        const fileStat = fs.statSync(full);
        if (fileStat.size > maxFileSize) {
          return { ok: false, error: "file_too_large", message: `file exceeds ${maxFileSize} bytes: ${full}` };
        }
      } catch {
        return { ok: false, error: "fs_failed", message: `failed to stat ${full}` };
      }
    }
  }

  // All checks pass. Delete the REALPATH-VALIDATED path — `rmSync` follows
  // intermediate symlinks, so deleting `absTarget` would let an ancestor
  // symlink repointed between (iv) and now escape containment (same approach
  // as `sweepResidualWorktreeDir`).
  try {
    fs.rmSync(realTarget, { recursive: true, force: true });
  } catch (err: any) {
    return { ok: false, error: "fs_failed", message: `rm failed: ${err?.message ?? String(err)}` };
  }
  return { ok: true };
}

// ── Pull request helpers (change: add-worktree-from-pull-request) ──────────

import type { PullRequestInfo } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

export type ListPrCode = "gh_not_authed" | "no_remote" | "gh_not_found" | "git_failed";

export interface ListPrSuccess {
  ok: true;
  data: PullRequestInfo[];
}

export interface ListPrFailure {
  ok: false;
  code: ListPrCode;
  stderr?: string;
}

/**
 * List open pull requests for the repo at `cwd` via `gh pr list`.
 * Returns typed `PullRequestInfo[]` with a collapsed `checkRollup`.
 */
export async function listPullRequests(opts: {
  cwd: string;
  ghPath: string;
}): Promise<ListPrSuccess | ListPrFailure> {
  const { cwd, ghPath } = opts;
  const args = [
    ghPath,
    "pr", "list",
    "--json", "number,title,headRefName,headRefOid,author,isDraft,isCrossRepository,statusCheckRollup",
    "--limit", "100",
  ];
  let stdout: string;
  try {
    // args[0] is the caller-injected absolute gh path — never a shell string.
    stdout = await execRaw(args[0], args.slice(1), cwd, { ...process.env, GH_PROMPT_DISABLED: "1" });
  } catch (err: any) {
    if (await binaryMissingAtAsync(err, cwd)) return { ok: false, code: "gh_not_found", stderr: String(err?.message ?? "") };
    const stderr = [err?.stderr, err?.stdout, err?.message]
      .map((v) => (v == null ? "" : String(v)))
      .filter((s) => s.length > 0)
      .join("\n");
    const s = stderr.toLowerCase();
    if (
      /not logged in|authentication required|gh auth login|http 401/i.test(s)
    ) {
      return { ok: false, code: "gh_not_authed", stderr };
    }
    if (
      /no such remote|does not appear to be a git repository|could not determine repo/i.test(s)
    ) {
      return { ok: false, code: "no_remote", stderr };
    }
    return { ok: false, code: "git_failed", stderr };
  }
  let raw: any[];
  try {
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed)) {
      return { ok: false, code: "git_failed", stderr: "gh returned non-array JSON" };
    }
    raw = parsed;
  } catch {
    return { ok: false, code: "git_failed", stderr: "malformed JSON from gh" };
  }
  const data: PullRequestInfo[] = raw.map((pr: any) => ({
    number: pr.number,
    title: pr.title ?? "",
    headRefName: pr.headRefName ?? "",
    headRefOid: pr.headRefOid ?? "",
    author: pr.author?.login ?? "",
    isDraft: pr.isDraft === true,
    isCrossRepository: pr.isCrossRepository === true,
    checkRollup: collapseCheckRollup(pr.statusCheckRollup),
  }));
  return { ok: true, data };
}

// ── Create worktree from PR (change: add-worktree-from-pull-request) ──────

export type AddWorktreeFromPrError =
  | AddWorktreeError
  | "pr_not_found"
  | "gh_not_authed";

export interface AddWorktreeFromPrSuccess {
  ok: true;
  path: string;
  branch: string;
  prNumber: number;
}

export interface AddWorktreeFromPrFailure {
  ok: false;
  error: AddWorktreeFromPrError;
  message: string;
  stderr?: string;
  orphanLikely?: boolean;
}

/**
 * Create a new worktree checked out at a pull request's head commit.
 *
 * Mechanic (Candidate B from design.md):
 *   1. `git fetch origin refs/pull/<N>/head:refs/pr/<N>`
 *   2. `git worktree add <path> -b pr-<N> refs/pr/<N>`
 *
 * Works for both same-repo and fork PRs because GitHub serves
 * `refs/pull/<N>/head` from the base repo.
 */
export async function addWorktreeFromPr(
  opts: {
    cwd: string;
    prNumber: number;
    path?: string;
  },
  internal?: AddWorktreeInternal,
): Promise<AddWorktreeFromPrSuccess | AddWorktreeFromPrFailure> {
  const { cwd, prNumber } = opts;
  // B1r: an option-like `path` is refused before any git process starts.
  if (opts.path !== undefined && opts.path !== "" && !isValidRefArg(opts.path)) return invalidRef("path");
  // D2: one resolution proves repo-ness and anchors the derived path. The
  // refusal happens BEFORE any fetch — an unresolvable checkout never
  // touches the network.
  const repoRoot = await resolveMainPathAsync(cwd);
  if (!repoRoot) {
    return (await gitBinaryMissingAsync())
      ? { ok: false, error: "git_not_found", message: "git binary not found" }
      : { ok: false, error: "not_a_repo", message: "not a git repository" };
  }

  // Defence in depth: the route validates, but this function is exported and
  // the value reaches `git fetch`, which honours option-like arguments.
  if (!Number.isSafeInteger(prNumber) || prNumber <= 0) {
    return { ok: false, error: "git_failed", message: "prNumber must be a positive integer" };
  }
  const pr = Number(prNumber);
  const localRef = `refs/pr/${pr}`;
  const localBranch = `pr-${pr}`;
  const worktreePath = opts.path ?? path.join(repoRoot, ".worktrees", `pr-${pr}`);

  // Step 1: Fetch the PR head ref — async + bounded (15 s). ARGV form — no shell;
  // env suppresses prompts. `prRefPreexisted` is recorded BEFORE the fetch so a
  // timeout removes only a ref this request created (an existing one is a cache).
  const prRefPreexisted = await refPreexisted(cwd, localRef);
  const fetched = await runGitBounded(["fetch", "--", "origin", `refs/pull/${pr}/head:${localRef}`], {
    cwd,
    budgetMs: GIT_TIMEOUT,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (fetched.killedByBudget) {
    const incomplete = prRefPreexisted || (await gitCapture(cwd, ["update-ref", "-d", localRef])).ok
      ? ""
      : ` (cleanup incomplete: ${localRef})`;
    return {
      ok: false,
      error: "git_failed",
      message: `git fetch timed out after ${budgetLabel(GIT_TIMEOUT)}${incomplete}`,
      stderr: fetched.stderr || undefined,
    };
  }
  if (fetched.code !== 0 || fetched.signal !== null || fetched.spawnError) {
    const stderr = fetched.stderr || String(fetched.spawnError?.message ?? "");
    if (fetched.spawnError && await binaryMissingAtAsync(fetched.spawnError, cwd)) {
      return { ok: false, error: "git_not_found", message: "git binary not found", stderr };
    }
    if (/couldn.t find remote ref|no such ref/i.test(stderr)) {
      return { ok: false, error: "pr_not_found", message: `PR #${prNumber} not found`, stderr };
    }
    if (/authentication|permission denied|terminal prompts disabled/i.test(stderr)) {
      return { ok: false, error: "gh_not_authed", message: "git fetch auth failed", stderr };
    }
    return { ok: false, error: "git_failed", message: "git fetch failed", stderr };
  }

  // Step 2: Pre-flight path check (git resolves a relative `path` against `cwd`).
  const targetAbs = path.resolve(cwd, worktreePath);
  if (fs.existsSync(targetAbs)) {
    const isEmpty = (() => {
      try { return fs.readdirSync(targetAbs).length === 0; } catch { return false; }
    })();
    if (!isEmpty) {
      const orphanLikely = await computeOrphanLikely(cwd, worktreePath, repoRoot);
      return {
        ok: false,
        error: "path_exists",
        message: `target path already exists and is not empty: ${worktreePath}`,
        orphanLikely,
      };
    }
  }

  // Step 3: Create the worktree (async, bounded; same cleanup as `addWorktree`).
  const addArgs = ["worktree", "add", "-b", localBranch, worktreePath, localRef];
  const snapshot = await takeAddSnapshot(cwd, targetAbs, { name: localBranch, startRef: localRef });
  const added = await runBoundedWorktreeAdd({
    cwd,
    args: addArgs,
    target: targetAbs,
    snapshot,
    internal,
    prRef: { ref: localRef, preexisted: prRefPreexisted },
  });
  if (!added.ok) {
    const { res } = added;
    if (added.timeoutMessage) {
      return { ok: false, error: "git_failed", message: added.timeoutMessage, stderr: res.stderr || undefined };
    }
    if (res.spawnError && await binaryMissingAtAsync(res.spawnError, cwd)) {
      return { ok: false, error: "git_not_found", message: "git binary not found", stderr: String(res.spawnError.message ?? "") };
    }
    const stderr = res.stderr || String(res.spawnError?.message ?? "");
    if (/already used by worktree at|is already checked out at/i.test(stderr)) {
      return { ok: false, error: "branch_in_use", message: `branch pr-${prNumber} is already checked out in another worktree`, stderr };
    }
    if (/A branch named.*already exists|branch '.*' already exists/i.test(stderr)) {
      return { ok: false, error: "branch_exists", message: `branch "${localBranch}" already exists`, stderr };
    }
    if (/'.*' already exists/i.test(stderr)) {
      const orphanLikely = await computeOrphanLikely(cwd, worktreePath, repoRoot);
      return { ok: false, error: "path_exists", message: `target path already exists: ${worktreePath}`, stderr, orphanLikely };
    }
    return { ok: false, error: "git_failed", message: "git worktree add failed", stderr };
  }

  // Housekeeping: append .worktrees/ to .git/info/exclude (same as addWorktree).
  if (!opts.path) {
    const commonDir = await resolveCommonDirAbsAsync(cwd);
    if (commonDir) {
      const excludePath = path.join(commonDir, "info", "exclude");
      try {
        const existing = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, "utf-8") : "";
        const result = ensureWorktreeExcludeLine(existing);
        if (result.appended) {
          fs.mkdirSync(path.dirname(excludePath), { recursive: true });
          fs.writeFileSync(excludePath, result.content);
        }
      } catch {
        // Non-fatal.
      }
    }
  }

  // Rewrite .pi/settings.json for the new worktree.
  rewriteWorktreePiSettings(worktreePath, repoRoot);

  return { ok: true, path: worktreePath, branch: localBranch, prNumber };
}

// ── Public lifecycle entry points ────────────────────────────────────
// Each wraps its `*Impl` body (documented above) in `guardMissing`, so a
// missing `git` binary surfaces as the stable `git_not_found` code from ANY
// probe or spawn inside the operation — never as `base_not_found`,
// `no_remote` or a "clean checkout". See change: harden-server-request-surfaces.

export function mergeWorktree(
  opts: Parameters<typeof mergeWorktreeImpl>[0],
): Promise<Awaited<ReturnType<typeof mergeWorktreeImpl>> | GitNotFoundFailure> {
  return guardMissingAsync(() => mergeWorktreeImpl(opts));
}

export function worktreeDiffStat(
  opts: Parameters<typeof worktreeDiffStatImpl>[0],
): Promise<Awaited<ReturnType<typeof worktreeDiffStatImpl>> | GitNotFoundFailure> {
  return guardMissingAsync(() => worktreeDiffStatImpl(opts));
}

export function pushBranch(
  opts: Parameters<typeof pushBranchImpl>[0],
): Promise<Awaited<ReturnType<typeof pushBranchImpl>> | GitNotFoundFailure> {
  return guardMissingAsync(() => pushBranchImpl(opts));
}

export function createPullRequest(
  opts: Parameters<typeof createPullRequestImpl>[0],
): Promise<Awaited<ReturnType<typeof createPullRequestImpl>> | GitNotFoundFailure> {
  return guardMissingAsync(() => createPullRequestImpl(opts));
}
