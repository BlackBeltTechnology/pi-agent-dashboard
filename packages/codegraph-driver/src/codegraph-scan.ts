/**
 * Approximate dry scan: how many files would CodeGraph consider, per top-level folder and per folder a
 * pattern names, for the CURRENT `exclude` / `include` / `deprioritize` lists — without writing an index.
 *
 * - Source of paths: `git ls-files` (tracked + untracked-not-ignored), spawned ONLY through `spawn.ts`
 *   (the single allowed spawner). `include` is a gitignore-style pattern list, so its candidates are the
 *   ignored files (`git ls-files -o -i --exclude-standard`) that match it. No git → a bounded walk of the
 *   tree (no `.gitignore` in that mode, `include` is moot).
 * - Never counted: CodeGraph's built-in skipped directories (not resurfaced by `include`), obvious binaries.
 *   `exclude` wins over `include`. Never followed: symlinks. Never walked: anything outside the real root.
 * - Patterns with a `..` segment or a Windows-absolute path are rejected before anything runs.
 * - Capped at 100,000 counted files / 5,000 ms; a capped scan returns partial counts flagged `truncated`.
 *   Exact numbers come from `codegraph status` after indexing.
 *
 * See change: codegraph-project-config-wizard (task 1.4).
 */
import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { type ConfigIssue, MAX_PATTERN_LENGTH, MAX_PATTERNS_PER_LIST } from "./codegraph-config.js";
import { CODEGRAPH_BUILTIN_SKIP_DIRS } from "./codegraph-presets.js";
import { run } from "./spawn.js";

const SCAN_MAX_ENTRIES = 100_000;
const SCAN_MAX_MS = 5_000;

// ───────────────────────────── patterns ─────────────────────────────

/** Why a pattern is not accepted by the scan (escapes the root, or is malformed); undefined when fine. */
export function patternIssue(pattern: string): string | undefined {
  if (pattern.length > MAX_PATTERN_LENGTH) return `must be at most ${MAX_PATTERN_LENGTH} characters`;
  if (pattern.includes("\0")) return "contains a NUL character";
  const body = pattern.startsWith("!") ? pattern.slice(1) : pattern;
  if (/^[A-Za-z]:[\\/]/.test(body) || body.startsWith("\\\\")) return "is an absolute path";
  if (body.split(/[\\/]/).includes("..")) return "escapes the project root (`..`)";
  return undefined;
}

/**
 * One glob compiled to a token list and matched by NFA simulation: O(tokens × path length) with no backtracking,
 * so a hostile pattern (`*a*a*a…b`) cannot stall the event loop the way a backtracking RegExp can.
 */
type Token =
  | { t: "lit"; ch: string }
  | { t: "one" } // `?` — any char but `/`
  | { t: "star" } // `*` — any run of non-`/` chars
  | { t: "anystar" } // a leading/whole `**` — any run of chars
  | { t: "gsopt" } // start of `**/` (`(?:.*/)?`): jump over it (empty) or into the following `anystar`, `/` pair
  | { t: "cls"; re: RegExp }; // one char from a class

interface CompiledPattern {
  tokens: Token[];
  negate: boolean;
  dirOnly: boolean;
}

/** The `.*` and `/` that follow a `gsopt`. */
const GLOBSTAR_REST: Token[] = [{ t: "anystar" }, { t: "lit", ch: "/" }];

/** `*` at `i`: its token and the index of its last consumed char. */
function starToken(glob: string, i: number): { token: Token; end: number; extra?: Token[] } {
  if (glob[i + 1] !== "*") return { token: { t: "star" }, end: i };
  const atStart = i === 0 || glob[i - 1] === "/";
  const next = glob[i + 2];
  if (atStart && next === "/") return { token: { t: "gsopt" }, end: i + 2, extra: GLOBSTAR_REST };
  if (atStart && next === undefined) return { token: { t: "anystar" }, end: i + 1 };
  return { token: { t: "star" }, end: i + 1 };
}

/** `[` at `i`: a character class when it closes, else a literal `[`. Throws on an unparseable class. */
function classToken(glob: string, i: number): { token: Token; end: number } {
  const close = glob.indexOf("]", i + (glob[i + 1] === "!" || glob[i + 1] === "^" ? 3 : 2));
  if (close === -1) return { token: { t: "lit", ch: "[" }, end: i };
  let cls = glob.slice(i + 1, close);
  const neg = cls.startsWith("!") || cls.startsWith("^");
  if (neg) cls = cls.slice(1);
  return { token: { t: "cls", re: new RegExp(`^[${neg ? "^" : ""}${cls.replace(/\\/g, "\\\\")}]$`) }, end: close };
}

function globToTokens(glob: string): Token[] {
  const tokens: Token[] = [];
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "\\" && i + 1 < glob.length) {
      tokens.push({ t: "lit", ch: glob[++i] });
    } else if (c === "*" || c === "[") {
      const part: { token: Token; end: number; extra?: Token[] } = c === "*" ? starToken(glob, i) : classToken(glob, i);
      tokens.push(part.token, ...(part.extra ?? []));
      i = part.end;
    } else {
      tokens.push(c === "?" ? { t: "one" } : { t: "lit", ch: c });
    }
  }
  return tokens;
}

const STAY = 1;
const ADVANCE = 2;

/** What one char `c` does to an NFA state sitting on `tok`: bit STAY (remain) and/or ADVANCE (move to the next token). */
function stepToken(tok: Token, c: string): number {
  switch (tok.t) {
    case "lit":
      return tok.ch === c ? ADVANCE : 0;
    case "one":
      return c !== "/" ? ADVANCE : 0;
    case "star":
      return c !== "/" ? STAY : 0;
    case "anystar":
      return STAY;
    case "cls":
      return tok.re.test(c) ? ADVANCE : 0;
    default:
      return 0; // gsopt only has epsilon moves
  }
}

/** Epsilon moves: a star may match nothing; `gsopt` may skip its whole 3-token group or enter it. */
function closure(tokens: readonly Token[], set: Uint8Array): void {
  for (let i = 0; i < tokens.length; i++) {
    if (!set[i]) continue;
    const t = tokens[i].t;
    if (t === "star" || t === "anystar") set[i + 1] = 1;
    else if (t === "gsopt") {
      set[i + 1] = 1;
      set[i + 3] = 1;
    }
  }
}

/** Does the whole of `text` match `tokens`? Linear-time NFA simulation over token positions. */
function matchTokens(tokens: readonly Token[], text: string): boolean {
  const n = tokens.length;
  let cur = new Uint8Array(n + 1);
  let next = new Uint8Array(n + 1);
  cur[0] = 1;
  closure(tokens, cur);
  for (let p = 0; p < text.length; p++) {
    next.fill(0);
    let any = false;
    for (let i = 0; i < n; i++) {
      if (!cur[i]) continue;
      const moves = stepToken(tokens[i], text[p]);
      if (moves & STAY) next[i] = 1;
      if (moves & ADVANCE) next[i + 1] = 1;
      any ||= moves !== 0;
    }
    if (!any) return false;
    closure(tokens, next);
    [cur, next] = [next, cur];
  }
  return cur[n] === 1;
}

/** Linear-time trims (a `/\/+$/` regex is quadratic on long runs of `/`, caller-supplied here). */
function trimLeadingSlashes(s: string): string {
  let i = 0;
  while (i < s.length && s[i] === "/") i++;
  return s.slice(i);
}

function trimTrailingSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === "/") end--;
  return s.slice(0, end);
}

/** gitignore: trailing spaces are ignored unless escaped with a backslash. */
function trimTrailingSpaces(s: string): string {
  let end = s.length;
  while (end > 0 && /\s/.test(s[end - 1] as string)) end--;
  if (end < s.length && end > 0 && s[end - 1] === "\\") end++; // keep one escaped whitespace char, as `(?<!\\)\s+$` did
  return s.slice(0, end);
}

function compilePattern(raw: string): CompiledPattern | undefined {
  let p = trimTrailingSpaces(raw);
  if (p === "" || p.startsWith("#")) return undefined;
  const negate = p.startsWith("!");
  if (negate) p = p.slice(1);
  const dirOnly = p.endsWith("/");
  p = trimTrailingSlashes(p);
  const leadingSlash = p.startsWith("/");
  p = trimLeadingSlashes(p);
  if (p === "") return undefined;
  const anchored = leadingSlash || p.includes("/");
  try {
    const tokens = globToTokens(p);
    return { tokens: anchored ? tokens : [{ t: "gsopt" }, ...GLOBSTAR_REST, ...tokens], negate, dirOnly };
  } catch {
    return undefined; // an unparseable glob matches nothing, like a tolerated bad entry
  }
}

/**
 * gitignore-style matcher over root-relative POSIX paths. Last matching pattern wins; a path below an
 * ignored directory is ignored (it cannot be re-included), as in git.
 */
export function createIgnoreMatcher(patterns: readonly string[]): (relPath: string, isDir: boolean) => boolean {
  const compiled = patterns.map(compilePattern).filter((c): c is CompiledPattern => c !== undefined);
  if (compiled.length === 0) return () => false;
  const lastMatch = (rel: string, isDir: boolean): boolean => {
    let ignored = false;
    for (const c of compiled) if ((isDir || !c.dirOnly) && matchTokens(c.tokens, rel)) ignored = !c.negate;
    return ignored;
  };
  const dirCache = new Map<string, boolean>();
  const dirIgnored = (dir: string): boolean => {
    const hit = dirCache.get(dir);
    if (hit !== undefined) return hit;
    const slash = dir.lastIndexOf("/");
    const result = (slash > 0 && dirIgnored(dir.slice(0, slash))) || lastMatch(dir, true);
    dirCache.set(dir, result);
    return result;
  };
  return (rel, isDir) => {
    const slash = rel.lastIndexOf("/");
    if (slash > 0 && dirIgnored(rel.slice(0, slash))) return true;
    return lastMatch(rel, isDir);
  };
}

// ───────────────────────────── candidates ─────────────────────────────

const NON_SOURCE_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "tiff", "svg", "psd",
  "woff", "woff2", "ttf", "otf", "eot",
  "zip", "gz", "tgz", "tar", "7z", "rar", "bz2", "xz", "jar", "war",
  "class", "o", "a", "so", "dylib", "dll", "exe", "bin", "dat", "db", "sqlite", "sqlite3", "wasm",
  "pdf", "mp3", "mp4", "mov", "avi", "wav", "ogg", "webm",
  "lock", "map",
]);

function isEgg(segment: string): boolean {
  return segment.endsWith(".egg-info");
}

const isBuiltinSkipDir = (name: string): boolean => CODEGRAPH_BUILTIN_SKIP_DIRS.has(name) || isEgg(name);

/** A candidate's relative path is usable: POSIX, inside the root, not in a built-in skipped directory, not a binary. */
function acceptablePath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\0") || /^[A-Za-z]:/.test(rel)) return false;
  const segments = rel.split("/");
  const last = segments.length - 1;
  for (let i = 0; i <= last; i++) {
    const s = segments[i];
    if (s === "" || s === "." || s === "..") return false;
    if (i < last && isBuiltinSkipDir(s)) return false;
  }
  const dot = segments[last].lastIndexOf(".");
  return !(dot > 0 && NON_SOURCE_EXT.has(segments[last].slice(dot + 1).toLowerCase()));
}

// ───────────────────────────── git ─────────────────────────────

type GitOutcome = { kind: "done"; stdout: string; truncated: boolean } | { kind: "timeout" } | { kind: "failed" };
/** Test seam: runs `git <args>` in `cwd`, bounded by `timeoutMs`. Default goes through `spawn.ts`. */
export type GitRunner = (args: string[], cwd: string, timeoutMs: number) => Promise<GitOutcome>;

const defaultGitRunner: GitRunner = async (args, cwd, timeoutMs) => {
  const out = await run({ command: "git", prefixArgs: [] }, args, { cwd, timeoutMs: Math.max(1, timeoutMs), env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" } });
  if (out.kind === "timeout") return { kind: "timeout" };
  if (out.kind !== "done" || out.exitCode !== 0) return { kind: "failed" };
  return { kind: "done", stdout: out.stdout, truncated: out.truncated };
};

/** Pathspecs that keep built-in skipped directories (potentially 100k+ files) out of git's own output. */
const BUILTIN_PATHSPECS = [".", ...[...CODEGRAPH_BUILTIN_SKIP_DIRS].map((d) => `:(exclude,glob)**/${d}/**`)];
const GIT_BASE = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "ls-files", "-z"];
const LIST_VISIBLE = [...GIT_BASE, "--cached", "--others", "--exclude-standard", "--", ...BUILTIN_PATHSPECS];
const LIST_IGNORED = [...GIT_BASE, "--others", "--ignored", "--exclude-standard", "--", ...BUILTIN_PATHSPECS];

function splitGitOutput(out: { stdout: string; truncated: boolean }): string[] {
  const parts = out.stdout.split("\0");
  parts.pop(); // after the final NUL it is empty — or, when the output was cut, a partial path
  return parts;
}

// ───────────────────────────── scan ─────────────────────────────

export interface ScanOptions {
  exclude?: readonly string[];
  include?: readonly string[];
  deprioritize?: readonly string[];
  /** Counted-file cap (default 100,000). */
  maxEntries?: number;
  /** Wall-clock cap in ms (default 5,000). */
  maxMs?: number;
  /** Test seams. */
  now?: () => number;
  runGit?: GitRunner;
}

export interface ScanRow {
  /** Top-level folder, a folder named by a pattern (`a/b`), or `.` for files at the root. */
  folder: string;
  count: number;
  kind: "top" | "pattern";
}

export type ScanResult =
  | { ok: true; rows: ScanRow[]; total: number; truncated: boolean; source: "git" | "walk" }
  | { ok: false; issues: ConfigIssue[] };

interface FolderPattern {
  folder: string;
  explicit: boolean;
  count: number;
  seen: boolean;
}

/** Folders a pattern names: no glob characters; a trailing slash (or files seen below it) makes it a folder. */
function folderPatterns(patterns: readonly string[]): FolderPattern[] {
  const byFolder = new Map<string, FolderPattern>();
  for (const raw of patterns) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("!") || trimmed.startsWith("#")) continue;
    const folder = trimTrailingSlashes(trimLeadingSlashes(trimmed));
    if (folder === "" || /[*?[\\]/.test(folder) || folder.split("/").some((s) => s === "" || s === "." || s === "..")) continue;
    if (folder.split("/").some(isBuiltinSkipDir)) continue; // never counted, so no row
    const explicit = trimmed.endsWith("/");
    const known = byFolder.get(folder);
    if (known) known.explicit ||= explicit;
    else byFolder.set(folder, { folder, explicit, count: 0, seen: false });
  }
  return [...byFolder.values()];
}

class Tally {
  total = 0;
  truncated = false;
  private readonly top = new Map<string, number>();
  private readonly start: number;
  private readonly isExcluded: (rel: string, isDir: boolean) => boolean;
  private readonly isIncluded: (rel: string, isDir: boolean) => boolean;
  private readonly hasInclude: boolean;
  private readonly folders: FolderPattern[];
  private readonly maxEntries: number;
  private readonly maxMs: number;
  private readonly now: () => number;

  constructor(folders: FolderPattern[], exclude: readonly string[], include: readonly string[], maxEntries: number, maxMs: number, now: () => number) {
    this.folders = folders;
    this.maxEntries = maxEntries;
    this.maxMs = maxMs;
    this.now = now;
    this.start = now();
    this.isExcluded = createIgnoreMatcher(exclude);
    this.isIncluded = createIgnoreMatcher(include);
    this.hasInclude = include.length > 0;
  }

  remainingMs(): number {
    return this.maxMs - (this.now() - this.start);
  }

  outOfTime(): boolean {
    return this.now() - this.start >= this.maxMs;
  }

  dirExcluded(rel: string): boolean {
    return this.isExcluded(rel, true);
  }

  noteDir(rel: string): void {
    for (const f of this.folders) if (f.folder === rel) f.seen = true;
  }

  /** Feed one candidate file. Returns false when the scan must stop (cap reached; `truncated` is set). */
  consider(rel: string, fromIgnoredList: boolean): boolean {
    if (this.outOfTime()) {
      this.truncated = true;
      return false;
    }
    if (!acceptablePath(rel)) return true;
    if (fromIgnoredList && (!this.hasInclude || !this.isIncluded(rel, false))) return true;
    const slash = rel.indexOf("/");
    const top = slash === -1 ? "." : rel.slice(0, slash);
    if (!this.top.has(top)) this.top.set(top, 0);
    this.markSeen(rel);
    if (this.isExcluded(rel, false)) return true;
    if (this.total >= this.maxEntries) {
      this.truncated = true;
      return false;
    }
    this.total++;
    this.top.set(top, (this.top.get(top) ?? 0) + 1);
    for (const f of this.folders) if (rel.startsWith(`${f.folder}/`)) f.count++;
    return true;
  }

  private markSeen(rel: string): void {
    for (const f of this.folders) if (rel.startsWith(`${f.folder}/`)) f.seen = true;
  }

  rows(): ScanRow[] {
    const rows: ScanRow[] = [...this.top]
      .map(([folder, count]): ScanRow => ({ folder, count, kind: "top" }))
      .sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder));
    const have = new Set(rows.map((r) => r.folder));
    for (const f of this.folders) {
      if (have.has(f.folder) || !(f.explicit || f.seen)) continue;
      have.add(f.folder);
      rows.push({ folder: f.folder, count: f.count, kind: "pattern" });
    }
    return rows;
  }
}

async function listDir(root: string, rel: string): Promise<Dirent[]> {
  try {
    const entries = await readdir(path.join(root, rel), { withFileTypes: true });
    return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  } catch {
    return [];
  }
}

/** Direct children of `rel`: files are fed to the tally; the subdirectories worth descending into are returned. */
async function visitDir(root: string, rel: string, tally: Tally, hasNegation: boolean): Promise<string[] | "stop"> {
  const subdirs: string[] = [];
  for (const e of await listDir(root, rel)) {
    const child = rel === "" ? e.name : `${rel}/${e.name}`;
    if (e.isFile()) {
      if (!tally.consider(child, false)) return "stop";
    } else if (e.isDirectory() && !isBuiltinSkipDir(e.name)) {
      tally.noteDir(child);
      if (hasNegation || !tally.dirExcluded(child)) subdirs.push(child);
    }
  }
  return subdirs;
}

async function walk(root: string, tally: Tally, hasNegation: boolean): Promise<void> {
  const stack: string[] = [""];
  while (stack.length > 0) {
    if (tally.outOfTime()) {
      tally.truncated = true;
      return;
    }
    const subdirs = await visitDir(root, stack.pop() as string, tally, hasNegation);
    if (subdirs === "stop") return;
    for (let i = subdirs.length - 1; i >= 0; i--) stack.push(subdirs[i]);
  }
}

function listIssues(lists: Record<string, readonly string[]>): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  for (const [field, patterns] of Object.entries(lists)) {
    if (patterns.length > MAX_PATTERNS_PER_LIST) {
      issues.push({ field, message: `has more than ${MAX_PATTERNS_PER_LIST} entries` });
      continue;
    }
    patterns.forEach((p, i) => {
      const problem = typeof p === "string" ? patternIssue(p) : "must be a string";
      if (problem) issues.push({ field, message: `entry ${i} ${problem}` });
    });
  }
  return issues;
}

/** Feed the ignored-but-included files (only run when `include` is non-empty). */
async function feedIgnored(runGit: GitRunner, root: string, tally: Tally): Promise<void> {
  const ignored = await runGit(LIST_IGNORED, root, Math.max(1, tally.remainingMs()));
  if (ignored.kind === "timeout") tally.truncated = true;
  if (ignored.kind !== "done") return;
  for (const rel of splitGitOutput(ignored)) if (!tally.consider(rel, true)) break;
  if (ignored.truncated) tally.truncated = true;
}

/** Git-backed listing. Returns false when git could not list (caller walks instead). */
async function scanViaGit(runGit: GitRunner, root: string, tally: Tally, hasInclude: boolean): Promise<boolean> {
  const visible = await runGit(LIST_VISIBLE, root, Math.max(1, tally.remainingMs()));
  if (visible.kind === "failed") return false;
  if (visible.kind === "timeout") {
    tally.truncated = true;
    return true;
  }
  let proceed = true;
  for (const rel of splitGitOutput(visible)) {
    proceed = tally.consider(rel, false);
    if (!proceed) break;
  }
  if (visible.truncated) tally.truncated = true;
  if (proceed && hasInclude) await feedIgnored(runGit, root, tally);
  return true;
}

/** Dry-scan `root` for the given pattern lists. Never throws; invalid patterns or a bad root answer `{ ok: false }`. */
export async function scanProject(root: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const lists = { exclude: opts.exclude ?? [], include: opts.include ?? [], deprioritize: opts.deprioritize ?? [] };
  const issues = listIssues(lists);
  if (issues.length > 0) return { ok: false, issues };

  let realRoot: string;
  try {
    realRoot = await realpath(root);
    if (!(await stat(realRoot)).isDirectory()) throw new Error("not a directory");
  } catch {
    return { ok: false, issues: [{ field: "root", message: "project directory does not exist" }] };
  }

  const tally = new Tally(
    folderPatterns([...lists.exclude, ...lists.include, ...lists.deprioritize]),
    lists.exclude,
    lists.include,
    opts.maxEntries ?? SCAN_MAX_ENTRIES,
    opts.maxMs ?? SCAN_MAX_MS,
    opts.now ?? Date.now,
  );
  let source: "git" | "walk" = "git";
  if (!(await scanViaGit(opts.runGit ?? defaultGitRunner, realRoot, tally, lists.include.length > 0))) {
    source = "walk";
    await walk(realRoot, tally, lists.exclude.some((p) => p.trim().startsWith("!")));
  }
  return { ok: true, rows: tally.rows(), total: tally.total, truncated: tally.truncated, source };
}
