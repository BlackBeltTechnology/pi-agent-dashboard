/**
 * Git tool module — Recipe-based API for git operations the dashboard runs
 * from multiple call sites (session-diff, git-info extension, doctor).
 *
 * Every function in this file is a thin wrapper over `run(recipe, input)`:
 * no `child_process` imports, no `process.platform` branches, no inline
 * shell-escape logic. The Recipe objects describe *what* git invocation
 * to run; the runner handles *how* to spawn it safely.
 *
 * Exit codes:
 *   `git diff`   exits 0 when there's a diff, 1 when there's nothing to
 *                show (we tolerate 1).
 *   Other commands exit 0 on success and non-zero on real errors.
 *
 * See change: platform-command-executor.
 */
import { realpathSync } from "node:fs";
import { realpath as fsRealpath } from "node:fs/promises";
import path from "node:path";
import type { GitPrChecks, GitPrState, GitStatus } from "../types.js";
import { type CheckRollupEntry, collapseCheckRollup } from "./check-rollup.js";
import { normalizePath, samePath } from "./paths.js";
import { type ExecError, type Recipe, type Result, type RunCtx, run, runAsync, unwrap } from "./runner.js";

/**
 * Parse `git status --porcelain=v2 --branch` stdout into a `GitStatus`.
 *
 * Porcelain v2 line kinds:
 *   `# branch.ab +A -B`  — ahead/behind header (absent when no upstream)
 *   `1 <XY> ...`         — ordinary changed file (X=staged, Y=unstaged; `.`=clean)
 *   `2 <XY> ...`         — renamed/copied file (same XY semantics)
 *   `u <XY> ...`         — unmerged (conflict) file
 *   `? <path>`           — untracked file
 *   `! <path>`           — ignored file (not counted)
 *
 * `dirtyCount` = distinct changed files = (1|2|u lines) + (? lines). A file
 * that is both staged and unstaged is one line → counted once toward
 * `dirtyCount`, but toward both `staged` and `unstaged`. Pure/total — an
 * empty or clean status yields all-zero counts.
 *
 * See change: add-session-uncommitted-indicator-and-commit.
 */
export function parseGitStatusV2(stdout: string): GitStatus {
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  let tracked = 0; // 1|2|u lines
  let ahead = 0;
  let behind = 0;

  for (const line of stdout.split("\n")) {
    if (line.length === 0) continue;
    const kind = line[0];
    if (kind === "#") {
      // `# branch.ab +A -B`
      if (line.startsWith("# branch.ab ")) {
        const m = /\+(-?\d+) -(-?\d+)/.exec(line);
        if (m) {
          ahead = Math.abs(parseInt(m[1], 10)) || 0;
          behind = Math.abs(parseInt(m[2], 10)) || 0;
        }
      }
      continue;
    }
    if (kind === "?") {
      untracked++;
      continue;
    }
    if (kind === "!") continue; // ignored
    if (kind === "1" || kind === "2" || kind === "u") {
      tracked++;
      // Field 2 is the two-char XY status (e.g. "1 .M ..." or "1 M. ...").
      const xy = line.split(" ", 2)[1] ?? "..";
      const x = xy[0];
      const y = xy[1];
      if (x && x !== ".") staged++;
      if (y && y !== ".") unstaged++;
    }
  }

  return {
    dirtyCount: tracked + untracked,
    staged,
    unstaged,
    untracked,
    ahead,
    behind,
  };
}

// ── Recipes (pure data) ─────────────────────────────────────────────────────

const GIT_TIMEOUT = 15_000;

interface WithCwd {
  cwd: string;
}

export const GIT_IS_REPO: Recipe<WithCwd, boolean> = {
  argv: () => ["git", "rev-parse", "--is-inside-work-tree"],
  parse: (out) => out.trim() === "true",
  timeout: GIT_TIMEOUT,
};

export const GIT_CURRENT_BRANCH: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "rev-parse", "--abbrev-ref", "HEAD"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

export const GIT_HEAD_SHA: Recipe<WithCwd & { short?: boolean }, string | undefined> = {
  argv: ({ short }) => short ? ["git", "rev-parse", "--short", "HEAD"] : ["git", "rev-parse", "HEAD"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

export const GIT_REMOTE_URL: Recipe<WithCwd & { remote?: string }, string | undefined> = {
  argv: ({ remote }) => ["git", "remote", "get-url", remote ?? "origin"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

export const GIT_COMMON_DIR: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "rev-parse", "--git-common-dir"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

export const GIT_TOPLEVEL: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "rev-parse", "--show-toplevel"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

/**
 * `git rev-parse --path-format=absolute --git-dir` — the PER-WORKTREE git dir.
 *
 * `--path-format=absolute` is part of the contract, not a preference: without
 * it git reports the relative `.git` at a checkout root and an absolute path
 * from a subdirectory, and `isLinkedWorktree` is an equality test between this
 * probe and `GIT_COMMON_DIR_ABS`. Mixed forms would make every normal checkout
 * report as a linked worktree.
 *
 * REQUIRES git >= 2.31.0 (the release that added `--path-format`). On an older
 * git both probes fail, `resolveCheckoutRootsFrom` returns `null`, and every
 * consumer degrades to its no-result branch: the folder card omits
 * `gitWorktree` and the kb guard rejects rather than admits. Fail-closed, but
 * it means worktree admission is unavailable below 2.31.
 * See change: add-git-checkout-root-resolver.
 */
export const GIT_DIR_ABS: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "rev-parse", "--path-format=absolute", "--git-dir"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

/** `git rev-parse --path-format=absolute --git-common-dir` — the SHARED git dir. */
export const GIT_COMMON_DIR_ABS: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

/**
 * Repository-LOCAL `core.worktree` on an explicit git dir, in argv form.
 *
 * `--local` (not a merged read) is required: a merged read returns a value set
 * in `~/.gitconfig` for every linked worktree on the machine, and this value
 * feeds an authorization anchor. Argv form (not a shell string) is required
 * because the git-dir path is runtime, cwd-derived input.
 * Exit 1 = the key is unset, which is the common case, not an error.
 */
export const GIT_CONFIG_LOCAL_CORE_WORKTREE: Recipe<WithCwd & { gitDir: string }, string | undefined> = {
  argv: ({ gitDir }) => ["git", "--git-dir", gitDir, "config", "--local", "--get", "core.worktree"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
  tolerate: [1],
};

/**
 * Repository-LOCAL `core.bare` on an explicit git dir, in argv form.
 *
 * Disambiguates a BARE hub that happens to be named `.git` (e.g.
 * `git init --bare /work/repo/.git`) from an ordinary checkout's `.git`. Both
 * present an identical common-dir basename, so the basename rule alone would
 * name `/work/repo` as the main checkout of a hub that has no checkout at all —
 * an over-broad anchor for an authorization consumer. `--local` for the same
 * reason as `core.worktree`: a merged read would inherit `~/.gitconfig`.
 *
 * `--type=bool` is part of the contract, not a preference: git accepts `yes`,
 * `on`, `1` and `true` as boolean-true, and a raw text read compared against
 * the literal `"true"` would classify `bare = yes` as NOT bare. `--type=bool`
 * makes git canonicalize to exactly `true` / `false`.
 *
 * Exit 1 = unset, which git's own boolean default reads as false.
 */
export const GIT_CONFIG_LOCAL_CORE_BARE: Recipe<WithCwd & { gitDir: string }, string | undefined> = {
  argv: ({ gitDir }) => ["git", "--git-dir", gitDir, "config", "--local", "--type=bool", "--get", "core.bare"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
  tolerate: [1],
};

export const GIT_DIFF: Recipe<WithCwd & { path: string; ref?: string }, string> = {
  argv: ({ path, ref }) => ["git", "diff", ref ?? "HEAD", "--", path],
  parse: (out) => out,
  timeout: GIT_TIMEOUT,
  // git diff exits 1 when --exit-code is set or in some configurations;
  // no diff is not an error for our callers.
  tolerate: [1],
};

export const GIT_NUMSTAT: Recipe<WithCwd & { ref?: string }, string> = {
  // `--relative` outputs pathnames relative to cwd (matching the cwd-relative
  // FileDiffEntry keys) and excludes changes outside cwd. Tab-separated:
  // `<adds>\t<dels>\t<path>`; binary files report `-` for the counts.
  argv: ({ ref }) => ["git", "diff", "--numstat", "--relative", ref ?? "HEAD"],
  parse: (out) => out,
  timeout: GIT_TIMEOUT,
  tolerate: [1],
};

/**
 * Batched whole-worktree content diff: one `git diff --relative HEAD` over
 * every changed file (no per-path arg). `--relative` yields cwd-relative
 * header paths matching the cwd-relative FileDiffEntry keys (same as
 * `GIT_NUMSTAT`). Callers split the patch per file on `diff --git ` header
 * boundaries. Run via `runAsync` (non-blocking) — this is the batched
 * replacement for the O(files) per-file `GIT_DIFF` spawn loop. See change:
 * fix-session-diff-eventloop-block.
 *
 * `maxBuffer` caps stdout at `GIT_DIFF_ALL_MAX_BYTES` (async runner only):
 * a whole-worktree diff past it fails `output-too-large` instead of being
 * buffered unbounded. See change: fix-session-diff-heap-retention (D3).
 */
const GIT_DIFF_ALL_MAX_BYTES = 32 * 1024 * 1024;
export const GIT_DIFF_ALL: Recipe<WithCwd & { ref?: string }, string> = {
  argv: ({ ref }) => ["git", "diff", "--relative", ref ?? "HEAD"],
  parse: (out) => out,
  timeout: GIT_TIMEOUT,
  tolerate: [1],
  maxBuffer: GIT_DIFF_ALL_MAX_BYTES,
};

export const GIT_STATUS_PORCELAIN: Recipe<WithCwd & { path?: string }, string> = {
  argv: ({ path }) =>
    path === undefined
      ? ["git", "status", "--porcelain"]
      : ["git", "status", "--porcelain", "--", path],
  parse: (out) => out,
  timeout: GIT_TIMEOUT,
};

/**
 * `git status --porcelain=v2 --branch` → parsed dirty/drift counts.
 * `--no-optional-locks`: a polled read must not refresh `.git/index` (that
 * rewrite would itself fire the index watcher and re-trigger the probe).
 * See change: optimize-polling-hot-paths.
 */
export const GIT_STATUS_V2: Recipe<WithCwd, GitStatus> = {
  argv: () => ["git", "--no-optional-locks", "status", "--porcelain=v2", "--branch"],
  parse: (out) => parseGitStatusV2(out),
  timeout: GIT_TIMEOUT,
};

// Reads for a polled header (ticket board). Every one passes `--no-optional-locks`, so `.git/index` stays
// untouched, and none fetches. See change: add-ticket-boardui (design D8).

/** Current branch, an unborn one included. `undefined` when `HEAD` is detached (exit 1). */
export const GIT_READONLY_BRANCH: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "--no-optional-locks", "symbolic-ref", "--short", "-q", "HEAD"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
  tolerate: [1],
};

/** Short commit id of `HEAD`. */
export const GIT_READONLY_SHORT_HEAD: Recipe<WithCwd, string | undefined> = {
  argv: () => ["git", "--no-optional-locks", "rev-parse", "--short", "HEAD"],
  parse: (out) => out.trim() || undefined,
  timeout: GIT_TIMEOUT,
};

/** Path of `cwd` below the top level, with a trailing `/`; empty at the top level. */
export const GIT_READONLY_PREFIX: Recipe<WithCwd, string> = {
  argv: () => ["git", "--no-optional-locks", "rev-parse", "--show-prefix"],
  parse: (out) => out.replace(/\r?\n$/, ""),
  timeout: GIT_TIMEOUT,
};

/**
 * Paths with uncommitted changes under `path` (relative to `cwd`), relative to the repository's top level.
 * `-z` keeps unusual names unquoted, `-uall` lists the files of an untracked folder. A rename gives both names.
 */
export const GIT_READONLY_CHANGED_PATHS: Recipe<WithCwd & { path: string }, string[]> = {
  argv: ({ path }) => ["git", "--no-optional-locks", "status", "--porcelain=v1", "-z", "-uall", "--", path],
  parse: (out) => {
    const entries = out.split("\0").filter(Boolean);
    const paths: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      paths.push(entry.slice(3));
      if (/^(?:[RC].|.[RC])/.test(entry) && i + 1 < entries.length) paths.push(entries[++i]);
    }
    return paths;
  },
  timeout: GIT_TIMEOUT,
};

/** Number of commits on `ref` that `HEAD` lacks and that touch `path`. Fails when `ref` does not resolve. */
export const GIT_READONLY_NEWER_COMMITS: Recipe<WithCwd & { ref: string; path: string }, number> = {
  argv: ({ ref, path }) => ["git", "--no-optional-locks", "rev-list", "--count", `HEAD..${ref}`, "--", path],
  parse: (out) => Number(out.trim()) || 0,
  timeout: GIT_TIMEOUT,
};

/**
 * `gh pr view --json number -q .number` — requires the `gh` CLI.
 * Returns undefined when there is no PR for the current branch (gh exits 1).
 */
/** Raw `gh pr view --json number,url,state,isDraft,statusCheckRollup` payload. */
export interface GhPrViewJson {
  number: number;
  url?: string;
  state?: string;
  isDraft?: boolean;
  statusCheckRollup?: CheckRollupEntry[] | null;
}

/** PR-status probe timeout. A timeout is classified as `failure`. */
export const GH_PR_STATUS_TIMEOUT = 20_000;

/**
 * PR status for the current branch. Deliberately NO `tolerate` — `gh` exits 1
 * both for "no pull requests found" and for generic errors, so the stderr is
 * needed to classify (see `classifyPrStatus`). Run via `runAsync` only (the
 * bridge tick must never block on `gh`). See change:
 * redesign-composer-session-strip (D5).
 */
export const GH_PR_STATUS: Recipe<WithCwd, GhPrViewJson> = {
  argv: () => ["gh", "pr", "view", "--json", "number,url,state,isDraft,statusCheckRollup"],
  parse: (out) => {
    const json = JSON.parse(out) as GhPrViewJson;
    if (!json || typeof json.number !== "number") throw new Error("gh pr view: missing number");
    return json;
  },
  timeout: GH_PR_STATUS_TIMEOUT,
};

/** Normalized PR status for one branch. */
export interface PrStatus {
  number: number;
  url: string | null;
  state: GitPrState;
  isDraft: boolean;
  checks: GitPrChecks;
}

/** Three-way probe classification. `absent` = known no PR; `failure` = unknown. */
export type PrStatusProbe =
  | { kind: "parsed"; value: PrStatus }
  | { kind: "absent" }
  | { kind: "failure"; reason: string };

const NO_PR_STDERR = /no pull requests found/i;
const PR_STATES: ReadonlySet<string> = new Set(["open", "closed", "merged"]);

/**
 * Pure classifier over a `GH_PR_STATUS` `Result`:
 *   - ok → parsed (state lowercased; unknown state → failure)
 *   - exit 1 + stderr `no pull requests found` → absent
 *   - everything else (other exit, 401, timeout, ENOENT, bad JSON) → failure
 */
export function classifyPrStatus(result: Result<GhPrViewJson>): PrStatusProbe {
  if (result.ok) {
    const raw = result.value;
    const state = (raw.state ?? "").toLowerCase();
    if (!PR_STATES.has(state)) return { kind: "failure", reason: `unknown PR state "${raw.state}"` };
    return {
      kind: "parsed",
      value: {
        number: raw.number,
        url: raw.url || null,
        state: state as GitPrState,
        isDraft: raw.isDraft === true,
        checks: collapseCheckRollup(raw.statusCheckRollup),
      },
    };
  }
  const err = result.error;
  if (err.kind === "exit" && err.code === 1 && NO_PR_STDERR.test(err.stderr)) return { kind: "absent" };
  switch (err.kind) {
    case "exit":
      return { kind: "failure", reason: `exit ${err.code}: ${err.stderr.trim().split("\n")[0] ?? ""}`.trim() };
    case "timeout":
      return { kind: "failure", reason: `timeout after ${err.timeoutMs}ms` };
    case "not-found":
      return { kind: "failure", reason: `${err.binary} not found` };
    default:
      return { kind: "failure", reason: err.message };
  }
}

/** Async PR-status probe for `cwd`. Never throws. */
export async function prStatusAsync(input: WithCwd): Promise<PrStatusProbe> {
  return classifyPrStatus(await runAsync(GH_PR_STATUS, input, { cwd: input.cwd }));
}

// ── Registry (for lint / docs / enumeration) ────────────────────────────────

export const GIT_RECIPES = {
  GIT_IS_REPO,
  GIT_CURRENT_BRANCH,
  GIT_HEAD_SHA,
  GIT_REMOTE_URL,
  GIT_COMMON_DIR,
  GIT_TOPLEVEL,
  GIT_DIR_ABS,
  GIT_COMMON_DIR_ABS,
  GIT_CONFIG_LOCAL_CORE_WORKTREE,
  GIT_DIFF,
  GIT_DIFF_ALL,
  GIT_NUMSTAT,
  GIT_STATUS_PORCELAIN,
  GIT_STATUS_V2,
  GH_PR_STATUS,
  GIT_READONLY_BRANCH,
  GIT_READONLY_SHORT_HEAD,
  GIT_READONLY_PREFIX,
  GIT_READONLY_CHANGED_PATHS,
  GIT_READONLY_NEWER_COMMITS,
} as const;

// ── Public API — typed functions (use Result for explicit control) ──────────

export function isGitRepo(input: WithCwd): Result<boolean> {
  return run(GIT_IS_REPO, input, { cwd: input.cwd });
}

export function currentBranch(input: WithCwd): Result<string | undefined> {
  return run(GIT_CURRENT_BRANCH, input, { cwd: input.cwd });
}

export function headSha(input: WithCwd & { short?: boolean }): Result<string | undefined> {
  return run(GIT_HEAD_SHA, input, { cwd: input.cwd });
}

export function remoteUrl(input: WithCwd & { remote?: string }): Result<string | undefined> {
  return run(GIT_REMOTE_URL, input, { cwd: input.cwd });
}

export function commonDir(input: WithCwd): Result<string | undefined> {
  return run(GIT_COMMON_DIR, input, { cwd: input.cwd });
}

export function toplevel(input: WithCwd): Result<string | undefined> {
  return run(GIT_TOPLEVEL, input, { cwd: input.cwd });
}

// ── Checkout-root resolution ────────────────────────────────────────────────
// See change: add-git-checkout-root-resolver.

/**
 * The three facts a consumer actually needs about a cwd's git layout.
 *
 * They are three separate fields on purpose. `dirname(--git-common-dir)` —
 * the derivation this type replaces — collapses them into one path and is
 * wrong whenever the git dir does not sit inside the checkout it serves
 * (submodule, worktree of a submodule, `--separate-git-dir`, bare, worktree
 * of a bare hub).
 */
export interface GitCheckoutRoots {
  /** The working tree containing the cwd; `null` for a bare repository. */
  thisCheckout: string | null;
  /** True iff the per-worktree git dir differs from the shared common dir. */
  isLinkedWorktree: boolean;
  /** The repository's primary working tree; `null` when it has none. */
  mainCheckout: string | null;
  /**
   * The canonical absolute `--git-common-dir` of the cwd — the repository's
   * IDENTITY, never a checkout anchor. It names a git directory, so it SHALL
   * NOT be used as a trust anchor, containment root, or admission path. It is
   * exposed so a consumer can run {@link isBoundCheckout} on
   * `thisCheckout` / `mainCheckout` without re-probing the cwd.
   */
  commonDir: string;
  /**
   * The canonical absolute per-worktree `--git-dir` the resolver already
   * probed. Lets a watcher attach without re-probing. Optional so hand-built
   * verdicts stay valid. See change: optimize-polling-hot-paths.
   */
  gitDir?: string;
}

/**
 * Injected git reads, so the resolution logic is unit-testable without
 * spawning git. The CANONICAL FORM is part of the contract — `gitDir` and
 * `commonDir` must both be absolute (`--path-format=absolute`) — because the
 * classifier compares them.
 */
export interface GitCheckoutRootProbes {
  gitDir: () => string | undefined;
  commonDir: () => string | undefined;
  topLevel: () => string | undefined;
  /** Repository-LOCAL `core.worktree` on the common dir; argv form only. */
  localCoreWorktree: (commonDir: string) => string | undefined;
  /**
   * Repository-LOCAL `core.bare` on the common dir; argv form only.
   *
   * THREE-valued on purpose. Collapsing `"unknown"` into `"not-bare"` would let
   * a probe timeout re-open the very fallback the bareness check exists to
   * close, so a probe that could not answer SHALL NOT be read as "not bare".
   * An UNSET key is `"not-bare"` — that is git's own boolean default, and it is
   * a successful read, not a failure to read.
   */
  localCoreBare: (commonDir: string) => GitBareness;
}

/** Outcome of the `core.bare` probe: answered false, answered true, or could not answer. */
export type GitBareness = "not-bare" | "bare" | "unknown";

/**
 * Whether `p` contains a `.git` path COMPONENT.
 *
 * Exact segment equality, never `includes(".git")`: an ordinary checkout
 * legitimately located at `/work/app.git` must not be rejected.
 */
export function hasGitPathSegment(p: string, platform: NodeJS.Platform = process.platform): boolean {
  return normalizePath(p, platform)
    .split(/[\\/]+/)
    .some((seg) => seg === ".git");
}

/** Call a probe, mapping any throw (timeout, missing binary) to `undefined`. */
function tryProbe(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** `localCoreBare`, with a throwing probe mapped to `"unknown"` (never `"not-bare"`). */
function readBareness(probes: GitCheckoutRootProbes, commonDir: string): GitBareness {
  try {
    return probes.localCoreBare(commonDir);
  } catch {
    return "unknown";
  }
}

/**
 * Whether the per-worktree git dir differs from the shared common dir.
 *
 * This IS the linked-worktree classifier. NOT common-dir-outside-toplevel (it
 * calls a submodule a worktree) and NOT `basename(commonDir) === ".git"` (it
 * calls a worktree-of-submodule and a worktree-of-bare non-worktrees).
 *
 * Shared by the sync core AND the async wiring so a pre-check cannot disagree
 * with the core about whether `core.worktree` is needed.
 */
function isLinked(
  gitDirRaw: string,
  commonDirRaw: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return !samePath(normalizePath(gitDirRaw, platform), normalizePath(commonDirRaw, platform), platform);
}

/**
 * Whether the common dir is named `.git` — i.e. whether the `core.bare` probe
 * is worth issuing at all. Shared by the sync core and the async wiring, so the
 * async pre-check cannot disagree with the core about whether bareness matters.
 */
function wantsBareness(commonDirRaw: string, platform: NodeJS.Platform = process.platform): boolean {
  return path.basename(normalizePath(commonDirRaw, platform)) === ".git";
}

/**
 * Resolve a cwd's checkout roots from injected probes.
 *
 * `--git-dir` and `--git-common-dir` are REQUIRED: both succeeding is what
 * proves the cwd is inside a repository, and either failing yields `null` (no
 * result) rather than a path derived from a partial probe.
 *
 * `--show-toplevel` is NOT required. It fails by design in a bare repository,
 * and that failure means `thisCheckout = null` for an EXISTING repo — which is
 * what keeps bare distinguishable from non-repo, so a consumer does not fall
 * through to a non-git code path.
 *
 * `mainCheckout` is returned VERBATIM. `core.worktree` is user-controlled and
 * git does not validate it, so rule 1 may yield a nonexistent path or one
 * inside a git dir. Validating it is the CONSUMER's obligation, because the
 * safe response differs by consumer (a display consumer omits the field; an
 * authorization consumer rejects).
 *
 * `platform` governs the ISOMORPHIC string helpers only (`normalizePath` /
 * `samePath`). The `node:path` calls below are native and always follow
 * `process.platform`, so passing a foreign `platform` cross-checks comparison
 * semantics, not separator parsing.
 */
export function resolveCheckoutRootsFrom(
  probes: GitCheckoutRootProbes,
  platform: NodeJS.Platform = process.platform,
): GitCheckoutRoots | null {
  const gitDirRaw = tryProbe(probes.gitDir);
  const commonDirRaw = tryProbe(probes.commonDir);
  if (!gitDirRaw || !commonDirRaw) return null;

  const gitDir = normalizePath(gitDirRaw, platform);
  const commonDir = normalizePath(commonDirRaw, platform);
  const topLevelRaw = tryProbe(probes.topLevel);
  const thisCheckout = topLevelRaw ? normalizePath(topLevelRaw, platform) : null;

  const isLinkedWorktree = isLinked(gitDir, commonDir, platform);
  if (!isLinkedWorktree) return { thisCheckout, isLinkedWorktree, mainCheckout: thisCheckout, commonDir, gitDir };

  // Rule 1 — repository-local `core.worktree`, resolved against the common dir.
  const configured = tryProbe(() => probes.localCoreWorktree(commonDir));
  if (configured) {
    return {
      thisCheckout,
      isLinkedWorktree,
      mainCheckout: normalizePath(path.resolve(commonDir, configured), platform),
      commonDir,
      gitDir,
    };
  }
  // Rule 2 — the parent of the common dir, when the common dir is named `.git`
  // AND the repository is CONFIRMED not bare. A bare hub may itself be named
  // `.git`, and its parent is then an ordinary directory with no checkout in
  // it; naming it would hand an authorization consumer an anchor the repo never
  // owned. The fallback requires a POSITIVE `"not-bare"`: an unanswerable probe
  // falls through to rule 3 (`null`) rather than silently re-opening the rule.
  const bare = wantsBareness(commonDir, platform) ? readBareness(probes, commonDir) : "unknown";
  if (bare === "not-bare") {
    return {
      thisCheckout,
      isLinkedWorktree,
      mainCheckout: normalizePath(path.dirname(commonDir), platform),
      commonDir,
      gitDir,
    };
  }
  // Rule 3 — a bare hub has no working tree to name.
  return { thisCheckout, isLinkedWorktree, mainCheckout: null, commonDir, gitDir };
}

/**
 * Canonical wiring of {@link resolveCheckoutRootsFrom} over the git recipes.
 *
 * Every consumer SHOULD call this rather than assembling its own probes, so
 * the `--path-format=absolute` requirement cannot be got wrong per call site.
 *
 * `timeout` overrides the recipes' default per probe — a request-path guard
 * resolves three probes and must not inherit a batch-job budget.
 */
export function checkoutRoots(input: WithCwd & { timeout?: number }): GitCheckoutRoots | null {
  const ctx = { cwd: input.cwd, timeout: input.timeout };
  return resolveCheckoutRootsFrom({
    gitDir: () => unwrap(run(GIT_DIR_ABS, input, ctx), undefined),
    commonDir: () => unwrap(run(GIT_COMMON_DIR_ABS, input, ctx), undefined),
    topLevel: () => unwrap(run(GIT_TOPLEVEL, input, ctx), undefined),
    localCoreWorktree: (commonDir) =>
      unwrap(run(GIT_CONFIG_LOCAL_CORE_WORKTREE, { cwd: input.cwd, gitDir: commonDir }, ctx), undefined),
    localCoreBare: (commonDir) => {
      const r = run(GIT_CONFIG_LOCAL_CORE_BARE, { cwd: input.cwd, gitDir: commonDir }, ctx);
      // A non-ok Result is a FAILURE to read (spawn error, timeout), not a
      // reading of "false". Unset is ok-with-no-value — git's boolean default.
      if (!r.ok) return "unknown";
      return r.value === "true" ? "bare" : "not-bare";
    },
  });
}

/**
 * Async twin of {@link GitCheckoutRootProbes}: the same reads, awaited.
 *
 * Exists so the async RESOLUTION logic is testable with injected probes — the
 * canonical wiring below is a thin adapter over it — and so the sync core and
 * the async form can be compared over identical degraded probes.
 */
export interface GitCheckoutRootAsyncProbes {
  gitDir: () => Promise<string | undefined>;
  commonDir: () => Promise<string | undefined>;
  topLevel: () => Promise<string | undefined>;
  localCoreWorktree: (commonDir: string) => Promise<string | undefined>;
  localCoreBare: (commonDir: string) => Promise<GitBareness>;
}

/** Await a probe, mapping any throw (timeout, missing binary) to `undefined`. */
async function tryProbeAsync(read: () => Promise<string | undefined>): Promise<string | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

/**
 * Resolve a cwd's checkout roots from injected ASYNC probes.
 *
 * Classification is NOT re-implemented here: phases 1 and 2 only RESOLVE the
 * probe answers, gated by the same {@link isLinked} / {@link wantsBareness}
 * predicates the sync core uses, and then hand them to
 * {@link resolveCheckoutRootsFrom} as memoized value thunks. One classification
 * lives in one place, so the two wirings cannot drift.
 *
 * A thunk for a probe that was not pre-run THROWS, which the core maps to
 * "failed" exactly as a real probe failure would — a wiring drift therefore
 * degrades to the fail-closed branch, never to a fabricated value.
 */
export async function resolveCheckoutRootsFromAsync(
  probes: GitCheckoutRootAsyncProbes,
  platform: NodeJS.Platform = process.platform,
): Promise<GitCheckoutRoots | null> {
  // Phase 1 — the required pair, plus the non-required toplevel.
  const [gitDir, commonDir, topLevel] = await Promise.all([
    tryProbeAsync(probes.gitDir),
    tryProbeAsync(probes.commonDir),
    tryProbeAsync(probes.topLevel),
  ]);
  if (!gitDir || !commonDir) return null;

  // Phase 2 — only what the core will actually consume, decided by the SAME
  // predicates the core applies, so the pre-check cannot disagree with it.
  let worktree: string | undefined;
  let bare: GitBareness | undefined;
  if (isLinked(gitDir, commonDir, platform)) {
    worktree = await tryProbeAsync(() => probes.localCoreWorktree(commonDir));
    if (!worktree && wantsBareness(commonDir, platform)) {
      try {
        bare = await probes.localCoreBare(commonDir);
      } catch {
        bare = "unknown";
      }
    }
  }

  return resolveCheckoutRootsFrom(
    {
      gitDir: () => gitDir,
      commonDir: () => commonDir,
      topLevel: () => topLevel,
      localCoreWorktree: () => worktree,
      localCoreBare: () => {
        if (bare === undefined) throw new Error("bareness probe was not pre-run");
        return bare;
      },
    },
    platform,
  );
}

/**
 * Async twin of {@link checkoutRoots} — same resolution, `runAsync` probes.
 *
 * The file-read route calls this: a remote caller can force layer 2 at will by
 * requesting an out-of-cwd path, so a slow `git` on the synchronous path would
 * be an event-loop DoS.
 */
export async function checkoutRootsAsync(
  input: WithCwd & { timeout?: number },
): Promise<GitCheckoutRoots | null> {
  const ctx = { cwd: input.cwd, timeout: input.timeout };
  return resolveCheckoutRootsFromAsync({
    gitDir: async () => unwrap(await runAsync(GIT_DIR_ABS, input, ctx), undefined),
    commonDir: async () => unwrap(await runAsync(GIT_COMMON_DIR_ABS, input, ctx), undefined),
    topLevel: async () => unwrap(await runAsync(GIT_TOPLEVEL, input, ctx), undefined),
    localCoreWorktree: async (commonDir) =>
      unwrap(await runAsync(GIT_CONFIG_LOCAL_CORE_WORKTREE, { cwd: input.cwd, gitDir: commonDir }, ctx), undefined),
    localCoreBare: async (commonDir) => {
      const r = await runAsync(GIT_CONFIG_LOCAL_CORE_BARE, { cwd: input.cwd, gitDir: commonDir }, ctx);
      if (!r.ok) return "unknown";
      return r.value === "true" ? "bare" : "not-bare";
    },
  });
}

/** Options for the repository-binding check. */
export interface BindCheckoutOptions {
  /** Per-probe timeout for re-resolving the candidate (up to five probes). */
  timeout?: number;
}

/** `realpathSync`, or `null` when the path does not exist. */
function realpathOrNull(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

/** `fs.promises.realpath`, or `null` when the path does not exist. */
async function realpathOrNullAsync(p: string): Promise<string | null> {
  try {
    return await fsRealpath(p);
  } catch {
    return null;
  }
}

/** Canonicalize for a binding compare: follow symlinks when possible, else normalize. */
function canonical(p: string, platform: NodeJS.Platform): string {
  return normalizePath(realpathOrNull(p) ?? p, platform);
}

/**
 * Async twin of {@link canonical}.
 *
 * The async binding path MUST NOT call `realpathSync`: a remote caller can force
 * layer 2 of containment at will, so a slow filesystem would block the event
 * loop outside every git probe timeout — the same DoS the async PROBES exist to
 * avoid. `fs.promises.realpath` keeps the whole path non-blocking.
 */
export async function canonicalAsync(p: string, platform: NodeJS.Platform = process.platform): Promise<string> {
  return normalizePath((await realpathOrNullAsync(p)) ?? p, platform);
}

/** Whether `p` is `base` itself or sits under it (native separators). */
function isUnder(p: string, base: string): boolean {
  const rel = path.relative(base, p);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}

/**
 * The binding decision over paths ALREADY canonicalized to real form. Signals
 * only; it re-canonicalizes the resolver's two fields through `canonicalize`,
 * which the caller supplies (sync or async), so the decision itself is written
 * once.
 */
function bindDecision(
  candidateCanon: string,
  commonCanon: string,
  reResolved: GitCheckoutRoots | null,
  reCommonCanon: string | null,
  reThisCanon: string | null,
  platform: NodeJS.Platform,
): boolean {
  if (!reResolved) return false;
  if (!reCommonCanon || !samePath(reCommonCanon, commonCanon, platform)) return false;
  if (!reThisCanon) return false;
  if (!samePath(reThisCanon, candidateCanon, platform)) return false;
  return !isUnder(candidateCanon, commonCanon);
}

/**
 * Pure binding decision — rules 2 and 3 of the repository-binding check, given
 * an already-realpath'd candidate and its ALREADY-RESOLVED checkout roots.
 *
 * Exported for tests, and so both consumers share one definition: the candidate
 * is bound when its re-resolution reports the same `commonDir` as the cwd AND
 * that result's `thisCheckout` IS the candidate (a checkout ROOT of that
 * repository, not a subdirectory of one and not a git-internal path).
 *
 * Rule 4 additionally rejects a candidate INSIDE the repository's own git
 * directory. MEASURED, not assumed: with a repository-local `core.worktree`
 * aimed at `<repo>/.git/x`, git DOES report that path as its `--show-toplevel`
 * (the configured worktree is what it calls the checkout), so rule 1's segment
 * test cannot be the only line of defence. The path comparison makes the
 * rejection structural instead of relying on a probe that does not fail there.
 * It is load-bearing for common dirs NOT named `.git` (a `--separate-git-dir`
 * checkout whose `core.worktree` aims into `elsewhere/app.git/x` passes rules
 * 1-3). Failure direction is narrowing, never over-reach.
 *
 * Rules implemented here: 2 (same common dir), 3 (candidate is its own
 * `thisCheckout`), 4 (not under the common dir). Rule 1 (the `.git`-segment
 * rejection) lives in {@link isBoundCheckout} / {@link isBoundCheckoutAsync}
 * because it must run BEFORE the re-resolution to save the probes.
 */
export function isBoundCheckoutFromRoots(
  candidate: string,
  commonDir: string,
  reResolved: GitCheckoutRoots | null,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return bindDecision(
    canonical(candidate, platform),
    canonical(commonDir, platform),
    reResolved,
    reResolved ? canonical(reResolved.commonDir, platform) : null,
    reResolved?.thisCheckout ? canonical(reResolved.thisCheckout, platform) : null,
    platform,
  );
}

/**
 * Whether `candidate` is BOUND to `commonDir`'s repository — the shared check
 * both containment and the kb cwd guard apply before using a resolved checkout
 * as a trust anchor.
 *
 * Because `mainCheckout` (and, under a repository-local `core.worktree`,
 * `thisCheckout`) is a user-controlled path the resolver returns VERBATIM, a
 * consumer must not trust it on the resolver's word. Re-resolving the candidate
 * and requiring it to point back at the same repository is that check.
 *
 * Fails closed: a nonexistent candidate, a `.git`-segment candidate, a
 * candidate inside the repository's own git dir, and any probe failure or
 * timeout all report unbound.
 */
export function isBoundCheckout(
  candidate: string,
  commonDir: string,
  opts: BindCheckoutOptions = {},
): boolean {
  const candidateReal = realpathOrNull(candidate);
  if (!candidateReal || hasGitPathSegment(candidateReal)) return false;
  return isBoundCheckoutFromRoots(
    candidateReal,
    commonDir,
    checkoutRoots({ cwd: candidateReal, timeout: opts.timeout }),
  );
}

/** Async twin of {@link isBoundCheckout}, for event-loop-sensitive consumers. */
export async function isBoundCheckoutAsync(
  candidate: string,
  commonDir: string,
  opts: BindCheckoutOptions = {},
): Promise<boolean> {
  const platform = process.platform;
  const candidateReal = await realpathOrNullAsync(candidate);
  if (!candidateReal || hasGitPathSegment(candidateReal)) return false;
  const reResolved = await checkoutRootsAsync({ cwd: candidateReal, timeout: opts.timeout });
  // Fully async canonicalization: see {@link canonicalAsync} for why the async
  // path must not reach `realpathSync`.
  const [candidateCanon, commonCanon, reCommonCanon, reThisCanon] = await Promise.all([
    canonicalAsync(candidateReal, platform),
    canonicalAsync(commonDir, platform),
    reResolved ? canonicalAsync(reResolved.commonDir, platform) : Promise.resolve(null),
    reResolved?.thisCheckout ? canonicalAsync(reResolved.thisCheckout, platform) : Promise.resolve(null),
  ]);
  return bindDecision(candidateCanon, commonCanon, reResolved, reCommonCanon, reThisCanon, platform);
}

// ── Classified resolution (harden-plugin-cwd-admission) ─────────────────────
// The unclassified resolvers above collapse a probe that did not COMPLETE
// (timeout, spawn failure, …) into the same "no result" as a definitive
// "not a repository". An authorization consumer must tell them apart: a
// failure to decide is not a refusal. The classified twins below share the
// resolution core and read `Result.error.kind` per probe; nothing above changes.

/** `fs.promises.realpath` outcome that keeps the errno. */
export type RealpathOutcome =
  | { kind: "ok"; path: string }
  /** `ENOENT` / `ENOTDIR`: the path (or a parent) does not exist. */
  | { kind: "missing" }
  /** Any other failure (`EACCES`, `ELOOP`, …): existence is undecided. */
  | { kind: "error"; code: string };

/** Errno-reporting async realpath. Unlike `realpathOrNullAsync` it never swallows a non-ENOENT error. */
export async function realpathAsync(p: string): Promise<RealpathOutcome> {
  try {
    return { kind: "ok", path: await fsRealpath(p) };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? "UNKNOWN";
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    return { kind: "error", code };
  }
}

/** Runs one git recipe. Production uses `runAsync`; tests inject Results. */
export type GitProbeRunner = <I, O>(recipe: Recipe<I, O>, input: I, ctx: RunCtx) => Promise<Result<O>>;

/** Options shared by the classified resolver and binding check. */
export interface ClassifiedGitOptions {
  /** Per-probe timeout. */
  timeout?: number;
  /** Aborting terminates in-flight probes (see `RunCtx.signal`). */
  signal?: AbortSignal;
  /** Called once per probe before it is issued. Paired with `onProbeEnd`. */
  onProbeStart?: () => void;
  /** Called once per probe when its child process has ended (or never started). */
  onProbeEnd?: () => void;
  /** Injected runner (tests). Defaults to `runAsync`. */
  runner?: GitProbeRunner;
  /** Injected errno-reporting realpath (tests). Defaults to {@link realpathAsync}. */
  realpath?: (p: string) => Promise<RealpathOutcome>;
}

/** Three-way outcome of the classified checkout-root resolution. */
export type ClassifiedCheckoutRoots =
  | { kind: "roots"; roots: GitCheckoutRoots }
  /** Definitive: a required probe completed with a non-zero exit — not a repository. */
  | { kind: "none" }
  /** A needed probe did not complete or gave an untrustworthy answer. */
  | { kind: "failed"; failedProbes: string[] };

/** Three-way outcome of the classified repository-binding check. */
export type ClassifiedBinding =
  | { kind: "bound" }
  | { kind: "unbound" }
  | { kind: "failed"; failedProbes: string[] };

/** Issue one probe through the (possibly injected) runner, pairing start/end exactly once. */
function classifiedRunner(opts: ClassifiedGitOptions): <I, O>(recipe: Recipe<I, O>, input: I) => Promise<Result<O>> {
  const runner = opts.runner ?? runAsync;
  const injected = opts.runner !== undefined;
  return async <I, O>(recipe: Recipe<I, O>, input: I): Promise<Result<O>> => {
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      opts.onProbeEnd?.();
    };
    opts.onProbeStart?.();
    try {
      return await runner(recipe, input, {
        cwd: (input as WithCwd).cwd,
        timeout: opts.timeout,
        signal: opts.signal,
        onClose: end,
      });
    } finally {
      // The real runner reports process exit through `onClose`; an injected one
      // has no process, so settling is the end — unless the probe was aborted,
      // where a process may still be dying and only `onClose` may say so.
      if (injected && !opts.signal?.aborted) end();
    }
  };
}

/**
 * Classified async twin of {@link checkoutRootsAsync}. Same resolution core,
 * different probe adapter (design D1):
 *
 * - `--git-dir` / `--git-common-dir`: non-zero `exit` → definitive "not a repository";
 *   any other error kind → failed.
 * - `--show-toplevel`: `exit` → `thisCheckout = null` (bare); other kinds → failed.
 * - `config core.worktree` / `core.bare`: only the tolerated "unset" is an answer;
 *   ANY other error (including `exit` ≠ 1, e.g. 128 for a corrupt config) → failed.
 *
 * Any failed probe makes the whole resolution `failed`: it is never read as an
 * unset value and never falls through to a weaker derivation rule.
 */
export async function checkoutRootsClassifiedAsync(
  input: WithCwd,
  opts: ClassifiedGitOptions = {},
): Promise<ClassifiedCheckoutRoots> {
  const exec = classifiedRunner(opts);
  const failed: string[] = [];
  // A cwd that is a regular file cannot host a process (`spawn ENOTDIR`): that is "this is not a
  // repository", a definitive answer — not a failed probe, which would read as `indeterminate`.
  // See change: core-cwd-admission (D6).
  let notADirectory = false;
  const fail = (name: string, error: ExecError) => {
    if (error.kind === "spawn-failure" && /\bENOTDIR\b/.test(error.message)) notADirectory = true;
    else if (!failed.includes(name)) failed.push(name);
  };
  const roots = await resolveCheckoutRootsFromAsync({
    gitDir: async () => {
      const r = await exec(GIT_DIR_ABS, input);
      if (r.ok) return r.value;
      if (r.error.kind !== "exit") fail("git-dir", r.error);
      return undefined;
    },
    commonDir: async () => {
      const r = await exec(GIT_COMMON_DIR_ABS, input);
      if (r.ok) return r.value;
      if (r.error.kind !== "exit") fail("git-common-dir", r.error);
      return undefined;
    },
    topLevel: async () => {
      const r = await exec(GIT_TOPLEVEL, input);
      if (r.ok) return r.value;
      if (r.error.kind !== "exit") fail("show-toplevel", r.error);
      return undefined;
    },
    localCoreWorktree: async (commonDir) => {
      const r = await exec(GIT_CONFIG_LOCAL_CORE_WORKTREE, { cwd: input.cwd, gitDir: commonDir });
      if (r.ok) return r.value;
      fail("config core.worktree", r.error);
      return undefined;
    },
    localCoreBare: async (commonDir) => {
      // A failed earlier read already decides the outcome: do not spend a spawn.
      if (failed.length > 0) return "unknown";
      const r = await exec(GIT_CONFIG_LOCAL_CORE_BARE, { cwd: input.cwd, gitDir: commonDir });
      if (!r.ok) {
        fail("config core.bare", r.error);
        return "unknown";
      }
      return r.value === "true" ? "bare" : "not-bare";
    },
  });
  if (notADirectory && failed.length === 0) return { kind: "none" };
  if (failed.length > 0) return { kind: "failed", failedProbes: failed };
  return roots ? { kind: "roots", roots } : { kind: "none" };
}

/**
 * Errno-aware canonicalization for a binding compare: follow symlinks, fall back to the
 * normalized path only when it does not exist, and report `null` for any OTHER failure
 * (the check cannot be decided — unlike {@link canonicalAsync}, which swallows it).
 */
async function canonicalClassified(
  p: string,
  platform: NodeJS.Platform,
  realpath: (p: string) => Promise<RealpathOutcome>,
): Promise<string | null> {
  const r = await realpath(p);
  if (r.kind === "error") return null;
  return normalizePath(r.kind === "ok" ? r.path : p, platform);
}

/**
 * Classified twin of {@link isBoundCheckoutAsync}: `bound`, `unbound`, or
 * `failed` when the candidate's re-resolution could not complete. The
 * unclassified twin keeps returning `false` for both unbound and failed.
 */
export async function bindCheckoutClassifiedAsync(
  candidate: string,
  commonDir: string,
  opts: ClassifiedGitOptions = {},
): Promise<ClassifiedBinding> {
  const platform = process.platform;
  const realpath = opts.realpath ?? realpathAsync;
  const real = await realpath(candidate);
  if (real.kind === "missing") return { kind: "unbound" };
  if (real.kind === "error") return { kind: "failed", failedProbes: ["realpath"] };
  if (hasGitPathSegment(real.path)) return { kind: "unbound" };
  const re = await checkoutRootsClassifiedAsync({ cwd: real.path }, opts);
  if (re.kind === "failed") return re;
  if (re.kind === "none") return { kind: "unbound" };
  const reResolved = re.roots;
  const [candidateCanon, commonCanon, reCommonCanon, reThisCanon] = await Promise.all([
    canonicalClassified(real.path, platform, realpath),
    canonicalClassified(commonDir, platform, realpath),
    canonicalClassified(reResolved.commonDir, platform, realpath),
    reResolved.thisCheckout ? canonicalClassified(reResolved.thisCheckout, platform, realpath) : Promise.resolve(""),
  ]);
  // A needed canonicalization that failed for a reason other than non-existence is a
  // failure to DECIDE, not an "unbound" answer.
  if (candidateCanon === null || commonCanon === null || reCommonCanon === null || reThisCanon === null) {
    return { kind: "failed", failedProbes: ["realpath"] };
  }
  return bindDecision(candidateCanon, commonCanon, reResolved, reCommonCanon, reThisCanon || null, platform)
    ? { kind: "bound" }
    : { kind: "unbound" };
}

export function diff(input: WithCwd & { path: string; ref?: string }): Result<string> {
  return run(GIT_DIFF, input, { cwd: input.cwd });
}

export function statusPorcelain(input: WithCwd & { path?: string }): Result<string> {
  return run(GIT_STATUS_PORCELAIN, input, { cwd: input.cwd });
}

/** Parsed working-tree dirtiness + upstream drift. */
export function gitStatusV2(input: WithCwd): Result<GitStatus> {
  return run(GIT_STATUS_V2, input, { cwd: input.cwd });
}

export function numstat(input: WithCwd & { ref?: string }): Result<string> {
  return run(GIT_NUMSTAT, input, { cwd: input.cwd });
}

// ── Best-effort convenience wrappers (swallow errors → default) ─────────────
// Callers that only want "the value or a default" without dealing with Result
// discriminants can use these instead.

export function isGitRepoOr(input: WithCwd, fallback = false): boolean {
  return unwrap(isGitRepo(input), fallback);
}

export function currentBranchOr(input: WithCwd, fallback?: string): string | undefined {
  return unwrap(currentBranch(input), fallback);
}

export function headShaOr(input: WithCwd & { short?: boolean }, fallback?: string): string | undefined {
  return unwrap(headSha(input), fallback);
}

export function remoteUrlOr(input: WithCwd & { remote?: string }, fallback?: string): string | undefined {
  return unwrap(remoteUrl(input), fallback);
}

export function commonDirOr(input: WithCwd, fallback?: string): string | undefined {
  return unwrap(commonDir(input), fallback);
}

export function toplevelOr(input: WithCwd, fallback?: string): string | undefined {
  return unwrap(toplevel(input), fallback);
}

export function diffOr(input: WithCwd & { path: string; ref?: string }, fallback = ""): string {
  return unwrap(diff(input), fallback);
}

export function statusPorcelainOr(input: WithCwd & { path?: string }, fallback = ""): string {
  return unwrap(statusPorcelain(input), fallback);
}

export function numstatOr(input: WithCwd & { ref?: string }, fallback = ""): string {
  return unwrap(numstat(input), fallback);
}

// ── Async (non-blocking) API — for hot request paths ────────────────────────
// These spawn via `runAsync` so no `spawnSync` blocks the event loop. Use them
// on server request paths (e.g. `/api/session-diff`) that must stay responsive
// while git reads large blobs. See change: fix-session-diff-eventloop-block.

/** Batched whole-worktree `git diff --relative HEAD` (async, one spawn). */
export function diffAll(input: WithCwd & { ref?: string }): Promise<Result<string>> {
  return runAsync(GIT_DIFF_ALL, input, { cwd: input.cwd });
}

/** Async `git rev-parse --is-inside-work-tree` → boolean (fallback on error). */
export async function isGitRepoOrAsync(input: WithCwd, fallback = false): Promise<boolean> {
  return unwrap(await runAsync(GIT_IS_REPO, input, { cwd: input.cwd }), fallback);
}

/** Async `git status --porcelain` → raw stdout (fallback on error). */
export async function statusPorcelainOrAsync(
  input: WithCwd & { path?: string },
  fallback = "",
): Promise<string> {
  return unwrap(await runAsync(GIT_STATUS_PORCELAIN, input, { cwd: input.cwd }), fallback);
}

/** Async `git diff --numstat --relative HEAD` → raw stdout (fallback on error). */
export async function numstatOrAsync(input: WithCwd & { ref?: string }, fallback = ""): Promise<string> {
  return unwrap(await runAsync(GIT_NUMSTAT, input, { cwd: input.cwd }), fallback);
}

/** Async `git rev-parse HEAD` → sha (fallback on error). */
export async function headShaOrAsync(
  input: WithCwd & { short?: boolean },
  fallback?: string,
): Promise<string | undefined> {
  return unwrap(await runAsync(GIT_HEAD_SHA, input, { cwd: input.cwd }), fallback);
}

/** Async `git --no-optional-locks status --porcelain=v2 --branch` → parsed status. */
export function gitStatusV2Async(input: WithCwd): Promise<Result<GitStatus>> {
  return runAsync(GIT_STATUS_V2, input, { cwd: input.cwd });
}

/** Async `git remote get-url` → url (fallback on error). See change: optimize-polling-hot-paths. */
export async function remoteUrlOrAsync(
  input: WithCwd & { remote?: string },
  fallback?: string,
): Promise<string | undefined> {
  return unwrap(await runAsync(GIT_REMOTE_URL, input, { cwd: input.cwd }), fallback);
}

/** Async current-branch read → ref name, `"HEAD"` when detached (fallback on error). */
export async function currentBranchOrAsync(input: WithCwd, fallback?: string): Promise<string | undefined> {
  return unwrap(await runAsync(GIT_CURRENT_BRANCH, input, { cwd: input.cwd }), fallback);
}
