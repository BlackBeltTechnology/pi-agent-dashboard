/**
 * Path resolution for the agent path gate — pi parity + canonicalisation.
 *
 * `resolveToolTargets` is the entry point: every absolute path a tool call may open.
 * pi changed its path rules in 1.11.0 and a session may run an older pi (the floor is
 * advisory), so a call is judged under BOTH readings and the stricter answer wins:
 *  - pi >= 1.11.0 reads the path as written (`@` and Unicode spaces kept); a tool that
 *    needs an existing entry takes the first of `toolPathCandidates` that names one;
 *  - older pi: `resolveToolPath` (Unicode spaces turned plain, `@` stripped), plus
 *    `resolveReadTarget` for `read`.
 * Both map win32 shell paths, expand `~`, convert `file://` and resolve against `cwd`.
 * A naive `path.resolve(cwd, arg)` would treat `~/.ssh/id_rsa` as `<cwd>/~/.ssh/id_rsa`
 * (in-root) while pi opens the real file — a fail-open bypass. A parity test pins the
 * 1.11.0 reading against the installed pi's own helpers.
 * See change: update-pi-core-1-11-adopt-apis (D8).
 *
 * `canonicalizeTarget` real-paths the nearest existing ancestor and re-appends
 * the not-yet-existing tail, so a symlink escape and a non-existent nested
 * target are both decided on the path the tool will actually open.
 *
 * `path` flavour / platform / realpath are injectable so win32 forms run on POSIX CI.
 *
 * Shared by the interactive path gate (`packages/extension/src/path-gate`) and the
 * fail-closed `path-containment-guard` extension, so there is one copy of the
 * realpath / case-folding / component-wise containment rules. `canonicalizeTarget`
 * also follows DANGLING symlinks (a write through one creates its target).
 * See change: ask-agent-file-access-in-chat (D2), add-path-containment-guard-extension (D1, D6).
 */
import * as fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { volumeCaseInsensitive } from "./canonical-subject.js";

export interface ResolveEnv {
  path: typeof nodePath;
  platform: NodeJS.Platform;
  homeDir: string;
  realpathSync: (p: string) => string;
  /** `fs.accessSync(p, F_OK)` as pi's `fileExists` (follows symlinks). Injectable for tests. */
  exists: (p: string) => boolean;
  /** `fs.statSync(p).isDirectory()`, false when missing. Injectable for tests. */
  isDirectory: (p: string) => boolean;
  /**
   * `fs.lstatSync(p).isSymbolicLink()`, false when missing. Optional: an env
   * literal without it behaves as before (no dangling-link following).
   */
  isSymlink?: (p: string) => boolean;
  /** `fs.readlinkSync(p)`. Optional, paired with `isSymlink`. */
  readlink?: (p: string) => string;
  /**
   * Non-throwing existence probe that does NOT follow symlinks (a dangling link exists). Optional: when
   * present, `canonicalizeTarget` skips the throwing `realpathSync` for a path that is simply missing -
   * the common case for the protected-file lists, where a thrown ENOENT per entry dominated the per-call
   * cost of the gate and the credential guard.
   */
  lexists?: (p: string) => boolean;
  /**
   * Three-way `lstat` lookup, as pi 1.11.0 asks about each candidate spelling: only `ENOENT` is
   * "missing"; any other failure is "error" and stops the search there. Optional: an env literal
   * without it answers from `exists`.
   */
  probe?: (p: string) => "entry" | "missing" | "error";
}

export function defaultResolveEnv(): ResolveEnv {
  return {
    path: nodePath,
    platform: process.platform,
    homeDir: os.homedir(),
    realpathSync: (p) => fs.realpathSync(p),
    exists: (p) => {
      try {
        fs.accessSync(p, fs.constants.F_OK);
        return true;
      } catch {
        return false;
      }
    },
    isDirectory: (p) => {
      try {
        return fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
    isSymlink: (p) => {
      try {
        return fs.lstatSync(p).isSymbolicLink();
      } catch {
        return false;
      }
    },
    readlink: (p) => fs.readlinkSync(p),
    lexists: (p) => {
      try {
        return fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined;
      } catch {
        return false; // ENOTDIR / EACCES: realpath would fail too
      }
    },
    probe: (p) => {
      try {
        fs.lstatSync(p);
        return "entry";
      } catch (err) {
        return (err as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "error";
      }
    },
  };
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** Git Bash / MSYS / Cygwin / WSL drive paths → native Windows form (pi parity). */
function normalizeWindowsShellPath(filePath: string): string {
  if (!filePath.startsWith("/") || filePath.startsWith("//") || filePath.includes("\\")) return filePath;
  const match = filePath.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
  if (!match) return filePath;
  const suffix = match[2]?.replaceAll("/", "\\");
  return `${match[1].toUpperCase()}:\\${suffix ?? ""}`;
}

/** pi's `normalizePath` (every version): win32 shell path, `~`, `file://`; the text is otherwise as written. */
function expandInput(input: string, env: ResolveEnv): string {
  const n = env.platform === "win32" ? normalizeWindowsShellPath(input) : input;
  if (n === "~") return env.homeDir;
  if (n.startsWith("~/") || (env.platform === "win32" && n.startsWith("~\\"))) {
    return env.path.join(env.homeDir, n.slice(2));
  }
  if (/^file:\/\//.test(n)) return fileURLToPath(n);
  return n;
}

/** Lexical resolution as pi 1.11.0's `resolveToCwd` (no filesystem access): the path as written. */
export function resolveAsWritten(input: string, cwd: string, env: ResolveEnv = defaultResolveEnv()): string {
  const expanded = expandInput(input, env);
  return env.path.isAbsolute(expanded) ? env.path.resolve(expanded) : env.path.resolve(expandInput(cwd, env), expanded);
}

/**
 * Lexical resolution exactly as `resolveToCwd` of pi before 1.11.0 (no filesystem access): Unicode
 * spaces turned plain and one leading `@` removed. The working directory is never changed.
 */
export function resolveToolPath(input: string, cwd: string, env: ResolveEnv = defaultResolveEnv()): string {
  const plain = input.replace(UNICODE_SPACES, " ");
  return resolveAsWritten(plain.startsWith("@") ? plain.slice(1) : plain, cwd, env);
}

/** `text` and the spellings macOS gives names a model types otherwise (pi's `variants`, same order). */
function variants(text: string): string[] {
  const nfd = text.normalize("NFD");
  return [
    text,
    text.replace(/ (AM|PM)\./gi, "\u202F$1."),
    nfd,
    text.replace(/'/g, "\u2019"),
    nfd.replace(/'/g, "\u2019"),
  ];
}

/** Every form of `text`, then every form of it with plain spaces: always the same count (pi's `forms`). */
function forms(text: string): string[] {
  return [...variants(text), ...variants(text.replace(UNICODE_SPACES, " "))];
}

/** Changed spellings of a `file://` URL, varied name by name on the decoded path (pi's `urlForms`). */
function urlForms(href: string): string[] {
  let url: URL;
  let names: string[][];
  try {
    url = new URL(href);
    names = url.pathname.split("/").map((name) => forms(decodeURIComponent(name)));
  } catch {
    return [];
  }
  const changed = new Set<string>();
  for (let form = 1; form < names[0].length; form++) {
    if (names.every((name) => name[form] === name[0])) continue;
    const varied = new URL(url);
    varied.pathname = names.map((name) => encodeURIComponent(name[form]).replace(/%3A/gi, ":")).join("/");
    changed.add(varied.href);
  }
  return [...changed];
}

/**
 * Port of pi 1.11.0's `readCandidates`: the absolute paths tried, in order, for a tool that needs an
 * existing entry. Deduplicated; the first is the path as written. Parity-tested against pi's own.
 */
export function toolPathCandidates(input: string, cwd: string, env: ResolveEnv = defaultResolveEnv()): string[] {
  const spellings = input.startsWith("file://") ? [input, ...urlForms(input)] : forms(input);
  return [...new Set(spellings.map((s) => resolveAsWritten(s, cwd, env)))];
}

/** The candidate pi 1.11.0 opens: the first that names an entry or cannot be checked, else the path as written. */
function firstExisting(candidates: readonly string[], env: ResolveEnv): string {
  if (candidates.length === 1) return candidates[0];
  const probe = env.probe ?? ((p: string) => (env.exists(p) ? "entry" : "missing"));
  return candidates.find((c) => probe(c) !== "missing") ?? candidates[0];
}

/**
 * The distinct absolute paths a pi file tool may open for `input`: pi 1.11.0's reading first, then an
 * older pi's (see the file header). One entry for most paths. Not canonicalised. Throws when a reading
 * cannot be placed (a malformed `file://` URL), as pi does; callers fail closed.
 */
export function resolveToolTargets(input: string, cwd: string, tool: string, env: ResolveEnv = defaultResolveEnv()): string[] {
  const current =
    tool === "write" ? resolveAsWritten(input, cwd, env) : firstExisting(toolPathCandidates(input, cwd, env), env);
  const older = resolveToolPath(input, cwd, env);
  return [...new Set([current, tool === "read" ? resolveReadTarget(older, env) : older])];
}

/**
 * What `read` of pi before 1.11.0 opens: its `resolveReadPath` tries the literal name, then —
 * only when it does not exist — an AM/PM narrow-no-break-space variant, an NFD
 * variant, a curly-quote variant and the NFD+curly combination (final name only,
 * same directory). The gate must decide on THAT path: an in-root variant that is a
 * symlink to an outside file would otherwise pass as the missing literal name.
 * `write` / `edit` of that pi use plain `resolveToCwd` (no fallback) and never call this.
 */
export function resolveReadTarget(resolved: string, env: ResolveEnv = defaultResolveEnv()): string {
  if (env.exists(resolved)) return resolved;
  const amPm = resolved.replace(/ (AM|PM)\./gi, "\u202F$1.");
  if (amPm !== resolved && env.exists(amPm)) return amPm;
  const nfd = resolved.normalize("NFD");
  if (nfd !== resolved && env.exists(nfd)) return nfd;
  const curly = resolved.replace(/'/g, "\u2019");
  if (curly !== resolved && env.exists(curly)) return curly;
  const nfdCurly = nfd.replace(/'/g, "\u2019");
  if (nfdCurly !== resolved && env.exists(nfdCurly)) return nfdCurly;
  return resolved;
}

/** Matches common `SYMLOOP_MAX`; shared across restarts within one canonicalisation. */
const MAX_SYMLINK_HOPS = 40;

/**
 * Resolve a symlink's text the way the kernel does: component by component from
 * the link's REAL parent (relative text) or from its own root (absolute text).
 * `..` is taken from the already-real prefix, so a symlinked intermediate
 * directory is followed first (a lexical `resolve(dirname, text)` would collapse
 * `..` as text — a bypass under a symlinked directory).
 */
function resolveLinkText(linkPath: string, text: string, env: ResolveEnv): string {
  const p = env.path;
  const root = p.isAbsolute(text) ? p.parse(text).root : "";
  let base = root || env.realpathSync(p.dirname(linkPath));
  const parts = text.slice(root.length).split(env.platform === "win32" ? /[\\/]+/ : "/");
  for (const part of parts) {
    if (part !== "" && part !== ".") base = part === ".." ? p.dirname(base) : realOrSelf(p.join(base, part), env);
  }
  return base;
}

/** `realpath` when the path exists, else the path itself (it may still be a dangling link). */
function realOrSelf(next: string, env: ResolveEnv): string {
  return tryRealpath(next, env) ?? next;
}

function tryRealpath(p: string, env: ResolveEnv): string | undefined {
  if (env.lexists && !env.lexists(p)) return undefined;
  try {
    return env.realpathSync(p);
  } catch {
    return undefined;
  }
}

/** Re-append the collected (leaf-first) tail below `base`. */
function joinTail(env: ResolveEnv, base: string, tail: readonly string[]): string {
  return tail.length ? env.path.join(base, ...[...tail].reverse()) : base;
}

/**
 * Real-path the nearest existing ancestor, re-appending the missing tail. A
 * dangling symlink on the walk is followed to its target (restarting from there,
 * hop-bounded; throws when exceeded or when its parent cannot be resolved).
 */
export function canonicalizeTarget(absPath: string, env: ResolveEnv = defaultResolveEnv()): string {
  const p = env.path;
  const tail: string[] = [];
  let cur = absPath;
  let hops = 0;
  for (;;) {
    const real = tryRealpath(cur, env);
    if (real !== undefined) return joinTail(env, real, tail);
    if (env.isSymlink?.(cur) && env.readlink) {
      if (++hops > MAX_SYMLINK_HOPS) throw new Error(`too many symbolic links resolving ${absPath}`);
      cur = joinTail(env, resolveLinkText(cur, env.readlink(cur), env), tail);
      tail.length = 0;
      continue;
    }
    const parent = p.dirname(cur);
    if (parent === cur) return joinTail(env, cur, tail);
    tail.push(p.basename(cur));
    cur = parent;
  }
}

function fold(s: string, ci: boolean): string {
  const nfc = s.normalize("NFC");
  return ci ? nfc.toLowerCase() : nfc;
}

/**
 * Whether the volume holding `canonical` compares case-insensitively. PROBED from
 * the volume on a real host (a case-sensitive APFS volume on macOS must not fold);
 * on an injected foreign flavour (tests) the platform default stands.
 */
export function defaultVolumeProbe(canonical: string, env: ResolveEnv): boolean {
  const realHost = env.path === nodePath && env.platform === process.platform;
  if (realHost) return volumeCaseInsensitive(canonical);
  return env.platform === "win32" || env.platform === "darwin";
}

/** Component-wise containment on already-canonical paths (never a string prefix). */
export function isWithinRoot(candidate: string, root: string, env: ResolveEnv, ci: boolean): boolean {
  const p = env.path;
  const c = fold(candidate, ci);
  const r = fold(root, ci);
  if (c === r) return true;
  const rel = p.relative(r, c);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel);
}

export interface WithinRootsOptions {
  env?: ResolveEnv;
  /** Force volume case sensitivity (tests). Default: probed from the volume. */
  caseInsensitive?: boolean;
  /** Injectable volume probe (path → folds case?). Default: the shared probe on a real host. */
  volumeCaseProbe?: (existingPathOrAncestor: string) => boolean;
}

/**
 * Whether `canonical` lies inside any of `roots` (all already canonical). Exact
 * (case-sensitive) match is valid on every volume, so the in-root hot path never
 * probes; only when it fails is the volume asked whether case folds.
 */
export function isPathWithinRoots(canonical: string, roots: readonly string[], opts: WithinRootsOptions = {}): boolean {
  const env = opts.env ?? defaultResolveEnv();
  const containedBy = (ci: boolean): boolean => roots.some((root) => isWithinRoot(canonical, root, env, ci));
  if (containedBy(false)) return true;
  const ci =
    opts.caseInsensitive ??
    (opts.volumeCaseProbe ? opts.volumeCaseProbe(canonical) : defaultVolumeProbe(canonical, env));
  return ci ? containedBy(true) : false;
}
