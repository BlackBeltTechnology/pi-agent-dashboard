/**
 * `openspec-pipeline isolate <enter|integrate|finish> --change <c> [--mode <m>]` (design D5).
 *
 * The git half of ship-it / ship-change for the three isolation modes:
 * - `enter` writes the entry record `<gitDir>/ship-it/<change>/entry.json`
 *   (`mode`, `branch`, `planningRef`, `startRef`), creates/switches the change branch (branch mode, from the
 *   LOCAL base HEAD so it carries the unpushed planning commit) and refuses a dirty tree on first entry,
 *   a detached HEAD (branch / in-place) and a second change in one checkout (branch).
 * - `integrate` fetches and merges `git.baseRef` (`--no-edit`, conflict recipes, abort on an unresolved
 *   conflict); a no-op in `in-place` mode.
 * - `finish` tears the harness down first, then: worktree → remove the worktree from the parent; branch →
 *   verify the merge through the forge CLI of `forge.kind`, switch to base, `pull --ff-only` or the
 *   non-destructive `rebase --onto <baseRef> <planningRef> <base>` repair, `branch -D` only for a verified
 *   MERGED PR whose head equals the local tip; in-place → one archive commit (+ push iff `git.pushInPlace`).
 * Every git / forge call is an argv array (no shell) with `--` before operands; `--change` / `--mode` are
 * validated before the first git call. Never `reset` / `clean`.
 * See change: add-portable-openspec-pipeline.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ConfigError, type Resolved, expandString, resolveConfig, validateChangeName } from "./config.ts";
import { execMain, findMainRoot } from "./trust.ts";

type Mode = "worktree" | "branch" | "in-place";
const MODES: readonly Mode[] = ["worktree", "branch", "in-place"];
const ACTIONS = ["enter", "integrate", "finish"] as const;
type Action = (typeof ACTIONS)[number];
const USAGE = "usage: openspec-pipeline isolate <enter|integrate|finish> --change <name> [--mode <worktree|branch|in-place>]";
const SHA_RE = /^[0-9a-f]{40,64}$/;

export interface Entry {
  change: string;
  mode: Mode;
  branch: string | null;
  planningRef: string | null;
  startRef: string;
}

const say = (m: string): void => void process.stdout.write(`isolate: ${m}\n`);
const warn = (m: string): void => void process.stderr.write(`isolate: ${m}\n`);
const refuse = (m: string): number => {
  warn(m);
  return 1;
};

// ---------------------------------------------------------------- argv

interface Parsed {
  action: Action;
  change?: string;
  mode?: Mode;
}

/** Parse + validate argv; the error string is a usage / validation problem (exit 2). Runs no git. */
export function parseArgs(argv: string[]): Parsed | string {
  const action = argv[0];
  if (!ACTIONS.includes(action as Action)) return USAGE;
  const out: Parsed = { action: action as Action };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--change" || a === "--mode") {
      const v = argv[++i];
      if (v === undefined) return `${a} needs a value\n${USAGE}`;
      if (a === "--change") {
        const bad = validateChangeName(v);
        if (bad) return `--change: ${bad}`;
        out.change = v;
      } else {
        if (!MODES.includes(v as Mode)) return `--mode: ${JSON.stringify(v)} is not one of ${MODES.join(", ")}`;
        out.mode = v as Mode;
      }
    } else return `unknown argument ${JSON.stringify(a)}\n${USAGE}`;
  }
  return out;
}

/** The `--mode` transition matrix (configured → requested): `worktree → branch` only; equal is a no-op. */
export function decideMode(configured: Mode, requested: Mode | undefined): Mode | string {
  if (requested === undefined || requested === configured) return configured;
  if (configured === "worktree" && requested === "branch") return "branch";
  return `--mode ${requested} refused: the configured isolation mode is ${configured}; only worktree → branch may be overridden`;
}

// ---------------------------------------------------------------- git

interface Run {
  status: number;
  stdout: string;
  stderr: string;
}

function git(cwd: string, args: string[]): Run {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.error ? String(r.error.message) : (r.stderr ?? "") };
}

const out = (r: Run): string => r.stdout.trim();
const why = (r: Run): string => (r.stderr.trim() || r.stdout.trim() || `exit ${r.status}`).split("\n").slice(0, 4).join(" | ");

interface Repo {
  top: string;
  gitDir: string;
  /** Main worktree root (the parent checkout when `top` is a linked worktree). */
  mainRoot: string;
  /** Current branch, `null` on a detached HEAD. */
  branch: string | null;
}

function openRepo(cwd: string): Repo | string {
  const t = git(cwd, ["rev-parse", "--show-toplevel", "--absolute-git-dir"]);
  if (t.status !== 0) return `not inside a git repository: ${why(t)}`;
  const [top, gitDir] = t.stdout.trim().split("\n") as [string, string];
  const head = git(top, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return { top, gitDir, mainRoot: findMainRoot(top, top), branch: head.status === 0 ? out(head) : null };
}

function resolveSha(cwd: string, ref: string): string | null {
  const r = git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return r.status === 0 && SHA_RE.test(out(r)) ? out(r) : null;
}

/** Porcelain paths of every modified / staged / untracked entry. */
function dirtyPaths(cwd: string): string[] {
  const r = git(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const recs = r.stdout.split("\0").filter(Boolean);
  const paths: string[] = [];
  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i] as string;
    paths.push(rec.slice(3));
    if (rec[0] === "R" || rec[0] === "C" || rec[1] === "R" || rec[1] === "C") i++;
  }
  return paths;
}

function checkBranchName(cwd: string, branch: string): string | null {
  if (branch.startsWith("-")) return `branch name ${JSON.stringify(branch)} starts with '-'`;
  const r = git(cwd, ["check-ref-format", "--branch", branch]);
  return r.status === 0 ? null : `branch name ${JSON.stringify(branch)} is not a valid ref name`;
}

// ---------------------------------------------------------------- entry record

const entryFile = (gitDir: string, change: string): string => path.join(gitDir, "ship-it", change, "entry.json");

export function readEntry(gitDir: string, change: string): Entry | null {
  try {
    const e = JSON.parse(fs.readFileSync(entryFile(gitDir, change), "utf8")) as Partial<Entry>;
    if (e && MODES.includes(e.mode as Mode) && typeof e.startRef === "string") return { branch: null, planningRef: null, ...e, change } as Entry;
  } catch {
    /* absent / corrupt → no record */
  }
  return null;
}

function writeEntry(gitDir: string, e: Entry): void {
  const file = entryFile(gitDir, e.change);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(e, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function listEntries(gitDir: string): Entry[] {
  const dir = path.join(gitDir, "ship-it");
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((n) => (validateChangeName(n) === null ? [readEntry(gitDir, n)] : [])).filter((e): e is Entry => e !== null);
}

// ---------------------------------------------------------------- change derivation

/** The `{change}` slot of `template` filled in `branch`, validated; `null` when it does not match. */
export function parseBranch(template: string, branch: string): string | null {
  const idx = template.indexOf("{change}");
  if (idx < 0) return null;
  const pre = template.slice(0, idx);
  const post = template.slice(idx + "{change}".length);
  if (branch.length < pre.length + post.length || !branch.startsWith(pre) || !branch.endsWith(post)) return null;
  const c = branch.slice(pre.length, branch.length - post.length);
  return validateChangeName(c) === null ? c : null;
}

function deriveChange(mode: Mode, cfg: Resolved, repo: Repo, given: string | undefined): string | string[] {
  if (given !== undefined) return given;
  const tpl = cfg.git.branchTemplate;
  if (mode === "worktree") {
    const base = path.basename(repo.top);
    const prefix = cfg.isolation.worktreePrefix;
    const c = base.startsWith(prefix) ? base.slice(prefix.length) : base;
    if (validateChangeName(c) === null) return c;
    return [`cannot derive the change name from the worktree directory ${JSON.stringify(base)} (prefix ${JSON.stringify(prefix)}); pass --change <name>`];
  }
  if (mode === "branch") {
    const c = repo.branch === null ? null : parseBranch(tpl, repo.branch);
    if (c !== null) return c;
    return [`cannot derive the change name: current branch ${JSON.stringify(repo.branch ?? "(detached HEAD)")} does not match branchTemplate ${JSON.stringify(tpl)}; pass --change <name>`];
  }
  return ["in-place mode needs --change <name> (there is no branch template to derive it from)"];
}

/** An entry recorded with a legal override (`worktree → branch`) keeps governing later steps. */
function modeFor(effective: Mode, entry: Entry | null): Mode {
  return entry !== null && effective === "worktree" && entry.mode === "branch" ? "branch" : effective;
}

// ---------------------------------------------------------------- enter

function enter(mode: Mode, cfg: Resolved, repo: Repo, change: string): number {
  const entry = readEntry(repo.gitDir, change);
  const { baseBranch } = cfg.git;

  if (mode === "worktree") {
    if (entry !== null) {
      say(`resume: entry record for ${change} exists (mode ${entry.mode})`);
      return 0;
    }
    const head = resolveSha(repo.top, "HEAD");
    if (head === null) return refuse("worktree has no commits");
    writeEntry(repo.gitDir, { change, mode, branch: repo.branch, planningRef: resolveSha(repo.top, `refs/heads/${baseBranch}`), startRef: head });
    say(`entered ${change} (worktree mode, branch ${repo.branch ?? "(detached)"})`);
    return 0;
  }

  if (repo.branch === null) {
    return refuse(`refusing: detached HEAD — ${mode} mode needs a checked-out branch; check one out and re-run`);
  }

  if (mode === "in-place") {
    if (entry !== null && entry.mode === "in-place" && entry.branch === repo.branch) {
      say(`resume: entry record for ${change} exists (startRef ${entry.startRef})`);
      return 0;
    }
    const dirty = dirtyPaths(repo.top);
    if (dirty.length) return refuse(`refusing: the working tree is dirty at first entry:\n${dirty.map((p) => `  ${p}`).join("\n")}`);
    const head = resolveSha(repo.top, "HEAD");
    if (head === null) return refuse("repository has no commits");
    writeEntry(repo.gitDir, { change, mode, branch: repo.branch, planningRef: head, startRef: head });
    say(`entered ${change} (in-place on ${repo.branch}, startRef ${head})`);
    return 0;
  }

  // branch mode
  const branch = expandString(cfg.git.branchTemplate, { change });
  const badName = checkBranchName(repo.top, branch);
  if (badName) return refuse(`git.branchTemplate (expanded): ${badName}`);
  if (entry !== null && entry.mode === "branch" && entry.branch === branch && repo.branch === branch) {
    say(`resume: on ${branch} with an entry record for ${change}; a dirty tree is allowed`);
    return 0;
  }
  const dirty = dirtyPaths(repo.top);
  const other = listEntries(repo.gitDir).find((e) => e.change !== change && e.mode === "branch" && e.branch === repo.branch);
  if (other && dirty.length) {
    return refuse(`refusing: change ${other.change} is in progress in this checkout (branch ${other.branch}, uncommitted work); only one change may be in progress per checkout — finish or commit ${other.change} first`);
  }
  if (dirty.length) return refuse(`refusing: the working tree is dirty at first entry:\n${dirty.map((p) => `  ${p}`).join("\n")}`);

  const planningRef = resolveSha(repo.top, `refs/heads/${baseBranch}`);
  if (planningRef === null) return refuse(`local base branch ${JSON.stringify(baseBranch)} does not exist; the change branch is created from it`);
  if (repo.branch !== branch) {
    const exists = git(repo.top, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).status === 0;
    const sw = exists ? git(repo.top, ["switch", "--", branch]) : git(repo.top, ["switch", "-c", branch, "--", baseBranch]);
    if (sw.status !== 0) return refuse(`cannot switch to ${branch}: ${why(sw)}`);
  }
  const startRef = resolveSha(repo.top, "HEAD");
  if (startRef === null) return refuse("HEAD does not resolve after switching");
  writeEntry(repo.gitDir, { change, mode, branch, planningRef, startRef });
  say(`entered ${change} on ${branch} (from local ${baseBranch} ${planningRef})`);
  return 0;
}

// ---------------------------------------------------------------- integrate

function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[\\^$.|+()[\]{}]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Resolve one conflicted file with `strategy`; `false` when the strategy is unknown or fails. */
function applyStrategy(cwd: string, strategy: string, file: string): boolean {
  if (strategy === "theirs" || strategy === "ours") {
    return git(cwd, ["checkout", `--${strategy}`, "--", file]).status === 0 && git(cwd, ["add", "--", file]).status === 0;
  }
  if (strategy === "union" || strategy === "union-keep") {
    const stage = (n: number): string | null => {
      const r = git(cwd, ["show", `:${n}:${file}`]);
      return r.status === 0 ? r.stdout : null;
    };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "isolate-union-"));
    try {
      const names = ["base", "ours", "theirs"].map((n) => path.join(tmp, n));
      const contents = [stage(1) ?? "", stage(2), stage(3)];
      if (contents[1] === null || contents[2] === null) return false;
      contents.forEach((c, i) => fs.writeFileSync(names[i] as string, c as string));
      const m = spawnSync("git", ["merge-file", "--union", "-p", names[1] as string, names[0] as string, names[2] as string], { encoding: "utf8" });
      if ((m.status ?? 255) > 127) return false;
      fs.writeFileSync(path.join(cwd, file), m.stdout);
      return git(cwd, ["add", "--", file]).status === 0;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return false;
}

async function resolveConflicts(cfg: Resolved, cwd: string, change: string): Promise<{ ok: boolean; files: string[] }> {
  const u = git(cwd, ["diff", "--name-only", "--diff-filter=U", "-z"]);
  const files = u.stdout.split("\0").filter(Boolean);
  if (!files.length) return { ok: false, files };
  const used = new Set<number>();
  for (const f of files) {
    const idx = cfg.git.conflictRecipes.findIndex((r) => globToRegExp(r.glob).test(f));
    const recipe = cfg.git.conflictRecipes[idx];
    if (!recipe || !applyStrategy(cwd, recipe.strategy, f)) return { ok: false, files };
    used.add(idx);
  }
  for (const idx of [...used].sort((a, b) => a - b)) {
    const then = cfg.git.conflictRecipes[idx]?.then;
    if (!then) continue;
    const code = await execMain([`git.conflictRecipes.${idx}.then`, "--change", change]);
    if (code !== 0) return { ok: false, files };
    for (const f of files) git(cwd, ["add", "--", f]);
  }
  return { ok: true, files };
}

async function integrate(mode: Mode, cfg: Resolved, repo: Repo, change: string): Promise<number> {
  if (mode === "in-place" || cfg.git.integrate === "none") {
    say("integrate skipped (in-place mode / git.integrate is none)");
    return 0;
  }
  const { remote, baseBranch, baseRef } = cfg.git;
  const f = git(repo.top, ["fetch", "--", remote, baseBranch]);
  if (f.status !== 0) return refuse(`git fetch ${remote} ${baseBranch} failed: ${why(f)}`);
  const m = git(repo.top, ["merge", "--no-edit", "--", baseRef]);
  if (m.status === 0) {
    say(`merged ${baseRef}: ${out(m).split("\n").pop() ?? ""}`);
    return 0;
  }
  const merging = git(repo.top, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).status === 0;
  if (!merging) return refuse(`git merge ${baseRef} failed: ${why(m)}`);
  const r = await resolveConflicts(cfg, repo.top, change);
  if (r.ok && git(repo.top, ["commit", "--no-edit"]).status === 0) {
    say(`merged ${baseRef}; conflicts resolved by recipes: ${r.files.join(", ")}`);
    return 0;
  }
  git(repo.top, ["merge", "--abort"]);
  return refuse(`merge conflict integrating ${baseRef}; merge aborted, the tree is unchanged. Conflicting files:\n${r.files.map((p) => `  ${p}`).join("\n")}`);
}

// ---------------------------------------------------------------- finish

type Verdict =
  | { kind: "merged"; head: string }
  | { kind: "not-merged"; state: string }
  | { kind: "unverified"; reason: string };

/** Ask the forge CLI of `forge.kind` whether `branch`'s PR / MR is merged, and at which head. */
function verifyMerge(cfg: Resolved, cwd: string, branch: string): Verdict {
  const kind = cfg.forge.kind;
  if (kind === "none") return { kind: "unverified", reason: "forge.kind is none, the merge cannot be verified" };
  const bin = cfg.forge.cli ?? (kind === "github" ? "gh" : "glab");
  const args = kind === "github" ? ["pr", "view", branch, "--json", "state,headRefOid"] : ["mr", "view", branch, "--output", "json"];
  const r = spawnSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (r.error || r.status !== 0) {
    return { kind: "unverified", reason: `${bin} ${args.slice(0, 2).join(" ")} failed: ${r.error ? r.error.message : (r.stderr || `exit ${r.status}`).trim()}` };
  }
  let j: unknown;
  try {
    j = JSON.parse(r.stdout);
  } catch {
    return { kind: "unverified", reason: `${bin} ${args.slice(0, 2).join(" ")} printed non-JSON output` };
  }
  const o = (typeof j === "object" && j !== null ? j : {}) as Record<string, unknown>;
  const state = typeof o.state === "string" ? o.state : undefined;
  const head = kind === "github" ? o.headRefOid : o.sha;
  if (state === undefined) return { kind: "unverified", reason: `${bin} reply has no state` };
  if (state.toLowerCase() !== "merged") return { kind: "not-merged", state };
  if (typeof head !== "string" || !SHA_RE.test(head)) return { kind: "unverified", reason: `${bin} reply has no usable head commit` };
  return { kind: "merged", head };
}

async function harnessDown(cfg: Resolved, change: string): Promise<void> {
  if (!cfg.harness.enabled || !cfg.harness.down) return;
  say("harness down");
  const code = await execMain(["harness.down", "--change", change]);
  if (code !== 0) warn(`harness.down exited ${code}; continuing — check for a leaked harness`);
}

/** `<archiveDir>/<date>-<change>` present at `ref` (tree) or in the working tree when `ref` is null. */
function archivedAt(cwd: string, archiveDir: string, change: string, ref: string | null): boolean {
  const re = new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${change}$`);
  if (ref === null) {
    try {
      return fs.readdirSync(path.join(cwd, archiveDir)).some((n) => re.test(n));
    } catch {
      return false;
    }
  }
  const r = git(cwd, ["ls-tree", "--name-only", "-z", ref, "--", `${archiveDir.replace(/\/+$/, "")}/`]);
  return r.stdout.split("\0").some((p) => re.test(path.posix.basename(p)));
}

/** Delete `branch` with `-D` when the deletion is allowed and the branch exists. */
function deleteBranch(cfg: Resolved, cwd: string, branch: string, localTip: string | null): void {
  if (localTip === null) return say(`branch ${branch} is already gone locally`);
  if (!cfg.forge.deleteBranch) return say(`branch ${branch} kept (forge.deleteBranch is false)`);
  const d = git(cwd, ["branch", "-D", "--", branch]);
  say(d.status === 0 ? `deleted branch ${branch} (was ${localTip})` : `branch ${branch} not deleted: ${why(d)}`);
}

/** Why the branch must stay, or `null` when the merge is verified and the tip equals the PR head. */
function keepReason(v: Verdict, branch: string, tip: string | null): string | null {
  if (v.kind === "unverified") return `branch ${branch} kept: unverified — ${v.reason}`;
  if (v.kind === "not-merged") return `branch ${branch} kept: PR state is ${v.state}, not MERGED`;
  if (tip !== null && tip !== v.head) return `branch ${branch} kept: local tip ${tip} differs from the PR head commit ${v.head}`;
  return null;
}

function updateBase(cfg: Resolved, cwd: string, change: string, entry: Entry | null): void {
  const { remote, baseBranch, baseRef } = cfg.git;
  const pull = git(cwd, ["pull", "--ff-only", "--", remote, baseBranch]);
  if (pull.status === 0) return say(`${baseBranch} fast-forwarded to ${baseRef}`);
  const tip = resolveSha(cwd, `refs/heads/${baseBranch}`);
  const planningRef = entry?.planningRef ?? null;
  const left = (reason: string): void =>
    warn(`${baseBranch} left unchanged: ${reason} (pull --ff-only: ${why(pull)}); planningRef ${planningRef ?? "(none recorded)"}`);
  if (planningRef === null) return left("no planningRef was recorded at entry, so the planning commit cannot be told apart from other local commits");
  if (tip !== planningRef) return left(`local ${baseBranch} tip ${tip} diverged from planningRef ${planningRef}`);
  if (!archivedAt(cwd, cfg.openspec.archiveDir, change, baseRef)) return left(`${cfg.openspec.archiveDir}/*-${change} is absent at ${baseRef}, the squash did not carry the planning content`);
  const rb = git(cwd, ["rebase", "--onto", baseRef, planningRef, baseBranch]);
  if (rb.status === 0) return say(`${baseBranch} moved to ${baseRef}; dropped planning commit ${planningRef} (recover with the reflog); planningRef ${planningRef}`);
  const inProgress = ["rebase-merge", "rebase-apply"].some((d) => fs.existsSync(path.resolve(cwd, out(git(cwd, ["rev-parse", "--git-path", d])))));
  if (inProgress) git(cwd, ["rebase", "--abort"]);
  left(`git rebase --onto stopped (${why(rb)}); aborted`);
}

async function finishBranch(cfg: Resolved, repo: Repo, change: string): Promise<number> {
  const entry = readEntry(repo.gitDir, change);
  const branch = entry?.branch ?? expandString(cfg.git.branchTemplate, { change });
  const { remote, baseBranch } = cfg.git;
  await harnessDown(cfg, change);
  const verdict = verifyMerge(cfg, repo.top, branch);
  const tip = resolveSha(repo.top, `refs/heads/${branch}`);
  if (repo.branch !== baseBranch) {
    const sw = git(repo.top, ["switch", "--", baseBranch]);
    if (sw.status !== 0) return refuse(`cannot switch back to ${baseBranch}: ${why(sw)}`);
  }
  const keep = keepReason(verdict, branch, tip);
  if (keep !== null) {
    say(keep);
    return 0;
  }
  const f = git(repo.top, ["fetch", "--", remote, baseBranch]);
  if (f.status !== 0) warn(`git fetch ${remote} ${baseBranch} failed: ${why(f)}`);
  else updateBase(cfg, repo.top, change, entry);
  deleteBranch(cfg, repo.top, branch, tip);
  say(`finished ${change} (branch mode)`);
  return 0;
}

async function finishWorktree(cfg: Resolved, repo: Repo, change: string): Promise<number> {
  const entry = readEntry(repo.gitDir, change);
  const branch = entry?.branch ?? repo.branch;
  await harnessDown(cfg, change);
  if (repo.mainRoot === repo.top) return refuse("this checkout is not a linked worktree; nothing to remove");
  const verdict = branch === null ? null : verifyMerge(cfg, repo.top, branch);
  const tip = branch === null ? null : resolveSha(repo.mainRoot, `refs/heads/${branch}`);
  const rm = git(repo.mainRoot, ["worktree", "remove", "--", repo.top]);
  if (rm.status !== 0) return refuse(`could not remove worktree ${repo.top}: ${why(rm)}`);
  say(`removed worktree ${repo.top}`);
  if (branch !== null && verdict !== null) {
    const keep = keepReason(verdict, branch, tip);
    if (keep !== null) say(keep);
    else deleteBranch(cfg, repo.mainRoot, branch, tip);
  }
  const parentBranch = git(repo.mainRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (parentBranch.status === 0 && out(parentBranch) === cfg.git.baseBranch) {
    const p = git(repo.mainRoot, ["pull", "--ff-only", "--", cfg.git.remote, cfg.git.baseBranch]);
    if (p.status !== 0) warn(`parent ${cfg.git.baseBranch} not fast-forwarded (left to the human): ${why(p)}`);
  }
  say(`finished ${change} (worktree mode)`);
  return 0;
}

async function finishInPlace(cfg: Resolved, repo: Repo, change: string): Promise<number> {
  await harnessDown(cfg, change);
  if (repo.branch === null) return refuse("refusing: detached HEAD — in-place mode needs a checked-out branch");
  if (!archivedAt(repo.top, cfg.openspec.archiveDir, change, null)) {
    return refuse(`${cfg.openspec.archiveDir}/<date>-${change} does not exist in the working tree; archive the change before finish`);
  }
  const paths = [cfg.openspec.changesDir, cfg.openspec.specsDir].filter((p) => fs.existsSync(path.join(repo.top, p)));
  const add = git(repo.top, ["add", "-A", "--", ...paths]);
  if (add.status !== 0) return refuse(`git add failed: ${why(add)}`);
  const msg = expandString(cfg.git.commitTemplate, { change }).replaceAll("{summary}", `archive ${change}`);
  const c = git(repo.top, ["commit", "-m", msg, "--", ...paths]);
  if (c.status !== 0) return refuse(`archive commit failed: ${why(c)}`);
  say(`archive commit ${resolveSha(repo.top, "HEAD") ?? ""} on ${repo.branch}`);
  if (cfg.git.pushInPlace) {
    const p = git(repo.top, ["push", "--", cfg.git.remote, repo.branch]);
    if (p.status !== 0) return refuse(`git push ${cfg.git.remote} ${repo.branch} failed: ${why(p)}`);
    say(`pushed ${repo.branch} to ${cfg.git.remote}`);
  }
  say(`finished ${change} (in-place mode)`);
  return 0;
}

// ---------------------------------------------------------------- main

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (typeof parsed === "string") {
    warn(parsed);
    return 2;
  }
  let cfg: Resolved;
  try {
    cfg = resolveConfig({ cwd: process.cwd() });
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    warn(e.lines.join("\n"));
    return e.exitCode;
  }
  const effective = decideMode(cfg.isolation.mode, parsed.mode);
  if (!MODES.includes(effective as Mode)) return refuse(effective);

  const repo = openRepo(cfg.projectRoot);
  if (typeof repo === "string") return refuse(repo);

  if (parsed.action === "enter" && effective !== "worktree" && repo.branch === null) {
    return refuse(`refusing: detached HEAD — ${effective} mode needs a checked-out branch; check one out and re-run`);
  }
  const derived = deriveChange(effective as Mode, cfg, repo, parsed.change);
  if (typeof derived !== "string") return refuse(derived.join("\n"));
  const change = derived;
  const mode = modeFor(effective as Mode, readEntry(repo.gitDir, change));

  switch (parsed.action) {
    case "enter":
      return enter(mode, cfg, repo, change);
    case "integrate":
      return integrate(mode, cfg, repo, change);
    case "finish":
      return mode === "in-place" ? finishInPlace(cfg, repo, change) : mode === "branch" ? finishBranch(cfg, repo, change) : finishWorktree(cfg, repo, change);
  }
}
