#!/usr/bin/env node
/**
 * Slow-tier lane: manifest → `vitest run` arguments (change: purge-low-signal-tests, design D2).
 *
 *   node scripts/slow-tier-args.mjs [--root <dir>]          # --exclude args, empty when the lane switch is "1"
 *   node scripts/slow-tier-args.mjs [--root <dir>] --list   # manifest entries (repo-relative), switch ignored
 *
 * `test:parallel` runs `SLOW_ARGS=$(node scripts/slow-tier-args.mjs) && … vitest run $SLOW_ARGS`; a non-zero
 * exit stops the script (fail closed), so a broken manifest never silently runs or skips the tier.
 *
 * The manifest (`scripts/test-selection/slow-tier.json`) is always validated first, in both switch states:
 * an array of unique repo-relative posix paths, each an existing `*.test.*` / `*.spec.*` file, none holding
 * whitespace or a glob metacharacter (`$SLOW_ARGS` is unquoted, and vitest reads `--exclude` as a glob).
 * Each entry is excluded relative to its owning project: the longest directory prefix among the projects
 * the root `vitest.config.ts` lists (a project entry naming a config file owns that file's directory).
 * Vitest configs are never edited: the selector's test index must keep seeing every file (design D1).
 *
 * One token per output line. Errors go to stderr, stdout stays empty, exit 1.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");
export const MANIFEST_REL = "scripts/test-selection/slow-tier.json";
/** The lane switch: only the exact string "1" turns the slow tier on. */
export const SWITCH_ENV = "RUN_SLOW_TESTS";

const TEST_NAME_RE = /\.(test|spec)\.[^/]+$/;
const UNSAFE_RE = /[\s*?[\]{}()!]/;

/** Thrown for every validation failure; `main` prints the message and exits 1. */
export class SlowTierError extends Error {}

/** Validated manifest entries of `root`, in file order. Throws SlowTierError. */
export function loadManifest(root = REPO_ROOT) {
  const file = path.join(root, MANIFEST_REL);
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new SlowTierError(`${MANIFEST_REL} unreadable: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  if (!Array.isArray(value)) throw new SlowTierError(`${MANIFEST_REL} must be a JSON array of repo-relative test file paths`);
  const seen = new Set();
  for (const entry of value) {
    if (typeof entry !== "string" || entry === "") throw new SlowTierError(`${MANIFEST_REL}: entry ${JSON.stringify(entry)} is not a non-empty string`);
    if (seen.has(entry)) throw new SlowTierError(`${MANIFEST_REL}: duplicate entry ${entry}`);
    seen.add(entry);
    if (path.isAbsolute(entry) || entry.split("/").some((seg) => seg === ".." || seg === "." || seg === "") || entry.includes("\\")) {
      throw new SlowTierError(`${MANIFEST_REL}: entry ${entry} must be a repo-relative posix path`);
    }
    if (UNSAFE_RE.test(entry)) throw new SlowTierError(`${MANIFEST_REL}: entry ${entry} holds whitespace or a glob character (the args are word-split and read as globs)`);
    if (!TEST_NAME_RE.test(entry)) throw new SlowTierError(`${MANIFEST_REL}: entry ${entry} is not a *.test.* / *.spec.* file`);
    let stat = null;
    try {
      stat = fs.statSync(path.join(root, entry));
    } catch {
      /* reported below */
    }
    if (!stat?.isFile()) throw new SlowTierError(`${MANIFEST_REL}: entry ${entry} does not exist on disk`);
  }
  return value;
}

/** Strip `//` and block comments (the root config's prose may quote path-like strings). */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
}

/** The `projects: [ … ]` array text of a vitest config, bracket-matched. */
function projectsArrayText(src) {
  const start = src.search(/\bprojects\s*:\s*\[/);
  if (start === -1) return null;
  let i = src.indexOf("[", start);
  const begin = i;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "[") depth++;
    else if (src[i] === "]" && --depth === 0) return src.slice(begin, i + 1);
  }
  return null;
}

/**
 * Project directories (repo-relative, posix) the root vitest config lists. Literal entries only: that is how the
 * root config spells every project (`ifPresent("…")` calls included); a glob entry is not resolved.
 */
export function listProjectDirs(root = REPO_ROOT) {
  const file = path.join(root, "vitest.config.ts");
  let src;
  try {
    src = fs.readFileSync(file, "utf8");
  } catch (e) {
    throw new SlowTierError(`root vitest.config.ts unreadable: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  const body = projectsArrayText(stripComments(src));
  if (!body) throw new SlowTierError("root vitest.config.ts: no literal `projects: [ … ]` array found");
  const dirs = new Set();
  for (const m of body.matchAll(/(["'])([^"'\n]+)\1/g)) {
    const lit = m[2].replace(/^\.\//, "").replace(/\/+$/, "");
    if (!lit || lit.includes("*")) continue;
    const dir = /\.[cm]?[jt]s$/.test(lit) ? path.posix.dirname(lit) : lit;
    dirs.add(dir === "." ? "" : dir);
  }
  return [...dirs];
}

/** `--exclude` token pairs: each entry relative to its owning project. Throws SlowTierError for an unowned entry. */
export function excludeArgs(entries, projectDirs) {
  const out = [];
  for (const entry of entries) {
    const owner = projectDirs
      .filter((d) => d === "" || entry.startsWith(`${d}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (owner === undefined) throw new SlowTierError(`${MANIFEST_REL}: entry ${entry} is under no project the root vitest.config.ts lists`);
    out.push("--exclude", owner === "" ? entry : entry.slice(owner.length + 1));
  }
  return out;
}

function parseArgs(argv) {
  let root = REPO_ROOT;
  let list = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] ?? "");
    else if (argv[i] === "--list") list = true;
    else throw new SlowTierError(`unknown argument ${argv[i]}`);
  }
  return { root, list };
}

export function main(argv = process.argv.slice(2), env = process.env) {
  try {
    const { root, list } = parseArgs(argv);
    const entries = loadManifest(root);
    if (list) {
      if (entries.length === 0) throw new SlowTierError(`${MANIFEST_REL} is empty: nothing to run as the slow tier`);
      process.stdout.write(`${entries.join("\n")}\n`);
      return 0;
    }
    if (env[SWITCH_ENV] === "1") return 0;
    const args = excludeArgs(entries, listProjectDirs(root));
    if (args.length) process.stdout.write(`${args.join("\n")}\n`);
    return 0;
  } catch (e) {
    if (!(e instanceof SlowTierError)) throw e;
    console.error(`[slow-tier-args] ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
