/**
 * Resurrected change-dir guard (ship-change step 4.5 + gate 8.5).
 *
 * A branch cut from a base holding OTHER changes' unpushed planning commits
 * carries those changes' active `openspec/changes/<x>/` folders. When `<x>`
 * ships through its own squash PR (and archives), this branch still "adds"
 * the folder relative to the merge-base, so its squash merge re-adds a stale,
 * unchecked copy next to the archived one. This finds (and with `fix` removes
 * and commits) every such folder: added on the branch (`base...HEAD`), not the
 * branch's own change, and archived as `archive/*-<x>` on `base`.
 *
 * CLI: openspec-pipeline stale-dirs --change <c> [--cwd <dir>] [--base origin/develop] [--fix]
 * Exit: 0 clean or fixed · 3 found without --fix · 1 usage / git error.
 */
import { execFileSync } from "node:child_process";

const CHANGES = "openspec/changes/";
const ARCHIVE_NAME = /^\d{4}-\d{2}-\d{2}-(.+)$/;

/** Pure: top-level change dirs among `addedPaths` that have an archived twin in `archiveDirs`, excluding `own`. */
export function findResurrected(addedPaths: string[], archiveDirs: string[], own: string): string[] {
  const archived = new Set<string>();
  for (const d of archiveDirs) {
    const m = ARCHIVE_NAME.exec(d.split("/").pop() ?? "");
    if (m) archived.add(m[1]);
  }
  const found = new Set<string>();
  for (const p of addedPaths) {
    if (!p.startsWith(CHANGES)) continue;
    const name = p.slice(CHANGES.length).split("/")[0];
    if (name && name !== "archive" && name !== own && archived.has(name)) found.add(name);
  }
  return [...found].sort();
}

export interface ScanOptions {
  cwd: string;
  change: string;
  base?: string;
  fix?: boolean;
}

export interface ScanResult {
  dirs: string[];
  committed: boolean;
}

const git = (cwd: string, args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const lines = (s: string): string[] => s.split("\n").map((l) => l.trim()).filter(Boolean);

export function scanResurrected({ cwd, change, base = "origin/develop", fix = false }: ScanOptions): ScanResult {
  const added = lines(git(cwd, ["diff", "--name-only", "--diff-filter=A", `${base}...HEAD`, "--", CHANGES]));
  const archive = lines(git(cwd, ["ls-tree", "--name-only", base, `${CHANGES}archive/`]));
  const dirs = findResurrected(added, archive, change);
  if (!fix || dirs.length === 0) return { dirs, committed: false };
  git(cwd, ["rm", "-r", "-q", "--", ...dirs.map((d) => `${CHANGES}${d}`)]);
  git(cwd, [
    "commit",
    "-q",
    "-m",
    `chore(openspec): drop stale change dirs archived on ${base}: ${dirs.join(", ")}`,
  ]);
  return { dirs, committed: true };
}

function parseArgs(argv: string[]): ScanOptions {
  const opts: ScanOptions = { cwd: process.cwd(), change: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fix") opts.fix = true;
    else if (a === "--change") opts.change = argv[++i] ?? "";
    else if (a === "--cwd") opts.cwd = argv[++i] ?? opts.cwd;
    else if (a === "--base") opts.base = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!opts.change) throw new Error("--change <name> is required");
  return opts;
}

/** CLI entry (`openspec-pipeline stale-dirs`). Returns the exit code: 0 clean/fixed, 3 found without --fix, 1 usage/git error. */
export function main(argv: string[]): number {
  try {
    const opts = parseArgs(argv);
    const r = scanResurrected(opts);
    if (r.dirs.length === 0) console.log("stale-change-dirs: clean");
    else if (r.committed) console.log(`stale-change-dirs: removed + committed ${r.dirs.join(", ")}`);
    else {
      console.log(`stale-change-dirs: branch re-adds archived change dirs: ${r.dirs.join(", ")} (re-run with --fix)`);
      return 3;
    }
    return 0;
  } catch (e) {
    console.error(`stale-change-dirs: ${(e as Error).message}`);
    return 1;
  }
}
