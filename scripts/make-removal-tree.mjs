#!/usr/bin/env node
/**
 * Build the "removal tree": a temp copy of the repo with `packages/flows-plugin`
 * and `packages/subagents-plugin` deleted, so CI / local runs prove no core
 * install, type-check, build or unit suite depends on either package.
 *
 * Steps (design D9):
 *   1. copy tracked + untracked-unignored files (git ls-files -co) to a temp dir
 *   2. delete both plugin packages
 *   3. drop their entries from packages/client/package.json (dependencies) and
 *      packages/server/package.json#piDashboard.bundledPlugins, and the plugin-boundary
 *      allowlist rows whose `from` file lived in a removed package, and their `publish.yml`
 *      allowlist entries
 *   4. regenerate packages/client/src/generated/plugin-registry.tsx (+ sources css)
 *      with THIS checkout's runtime (needs this checkout's node_modules)
 *   5. refresh pnpm-lock.yaml with `pnpm install --lockfile-only`
 *   6. `git init` + one commit (guards and tests shell out to `git ls-files` / `git grep`)
 *
 * Usage: node scripts/make-removal-tree.mjs [--out <dir>] [--skip-lockfile] [--keep-registry] [--skip-git]
 * Prints the tree path on the last stdout line.
 * See change: externalize-flows-and-subagents (task 5.7).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REMOVED_PACKAGES = ["flows-plugin", "subagents-plugin"];
export const REMOVED_NAMES = REMOVED_PACKAGES.map(
  (p) => `@blackbelt-technology/pi-dashboard-${p}`,
);

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

/** Pure: strip both plugins from a client package.json object. */
export function dropClientDeps(pkg) {
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    if (!pkg[field]) continue;
    for (const n of REMOVED_NAMES) delete pkg[field][n];
  }
  return pkg;
}

/** Pure: strip both plugins from a server package.json `piDashboard.bundledPlugins`. */
export function dropBundledPlugins(pkg) {
  const list = pkg.piDashboard?.bundledPlugins;
  if (Array.isArray(list)) {
    pkg.piDashboard.bundledPlugins = list.filter((e) => !REMOVED_PACKAGES.includes(e));
  }
  return pkg;
}

/** Pure: drop plugin-boundary rows whose `from` file lives in a removed package (e.g. a moved test's edge to automation). */
export function dropAllowlistRows(allowlist) {
  const inRemoved = (f) => REMOVED_PACKAGES.some((p) => f.startsWith(`packages/${p}/`));
  allowlist.rows = (allowlist.rows ?? []).filter((r) => !inRemoved(r.from));
  return allowlist;
}

/** Pure: drop the two plugins' package names from a workflow's publish allowlist (one quoted name per line). */
export function dropPublishEntries(text) {
  return text
    .split("\n")
    .filter((line) => !REMOVED_NAMES.some((n) => line.includes(`"${n}"`)))
    .join("\n");
}

function editJson(file, fn) {
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, `${JSON.stringify(fn(json), null, 2)}\n`);
}

function parseArgs(argv) {
  const opts = { out: undefined, skipLockfile: false, keepRegistry: false, skipGit: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") opts.out = path.resolve(argv[++i]);
    else if (argv[i] === "--skip-lockfile") opts.skipLockfile = true;
    else if (argv[i] === "--keep-registry") opts.keepRegistry = true;
    else if (argv[i] === "--skip-git") opts.skipGit = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return opts;
}

/** Regenerate the registry for `out` using this checkout's runtime (the tree has no node_modules yet). */
async function regenerateRegistry(out) {
  const { createJiti } = await import("jiti");
  const jiti = createJiti(import.meta.url, { interopDefault: true });
  const mod = await jiti.import(path.join(repoRoot, "packages/dashboard-plugin-runtime/src/vite-plugin/index.ts"));
  const { changed } = mod.regeneratePluginRegistry(out, false);
  console.info(`[make-removal-tree] plugin registry ${changed ? "regenerated" : "unchanged"}`);
}

export async function makeRemovalTree(opts = {}) {
  const requested = opts.out ?? fs.mkdtempSync(path.join(os.tmpdir(), "pi-removal-tree-"));
  fs.mkdirSync(requested, { recursive: true });
  // Resolve symlinks (macOS /tmp → /private/tmp): tsc declaration emit (TS2883) emits non-portable
  // `../../private/tmp/...` references for a tree reached through a symlinked path.
  const out = fs.realpathSync(requested);

  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
    cwd: repoRoot,
    maxBuffer: 256 * 1024 * 1024,
  })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const skip = (f) => REMOVED_PACKAGES.some((p) => f.startsWith(`packages/${p}/`));
  for (const f of files) {
    if (skip(f)) continue;
    const src = path.join(repoRoot, f);
    if (!fs.existsSync(src)) continue; // deleted in the working tree, not yet committed
    const dst = path.join(out, f);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { verbatimSymlinks: true });
  }
  for (const p of REMOVED_PACKAGES) fs.rmSync(path.join(out, "packages", p), { recursive: true, force: true });

  editJson(path.join(out, "packages/client/package.json"), dropClientDeps);
  editJson(path.join(out, "packages/server/package.json"), dropBundledPlugins);
  editJson(path.join(out, "scripts/plugin-boundary-allowlist.json"), dropAllowlistRows);
  const publish = path.join(out, ".github/workflows/publish.yml");
  if (fs.existsSync(publish)) fs.writeFileSync(publish, dropPublishEntries(fs.readFileSync(publish, "utf8")));

  if (!opts.skipLockfile) {
    execFileSync("pnpm", ["install", "--lockfile-only", "--ignore-scripts"], { cwd: out, stdio: "inherit" });
  }
  if (!opts.keepRegistry) await regenerateRegistry(out);

  // A git repo: many guards/tests shell out to `git ls-files` / `git grep` (repo-hygiene, isolate gates, …).
  if (!opts.skipGit) {
    const git = (...args) => execFileSync("git", ["-c", "user.name=removal-tree", "-c", "user.email=removal-tree@localhost", ...args], { cwd: out, stdio: "ignore" });
    git("init", "-q");
    // Tests that read `git remote get-url origin` (shared platform-git) need the source checkout's origin.
    try {
      const origin = execFileSync("git", ["remote", "get-url", "origin"], { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
      if (origin) git("remote", "add", "origin", origin);
    } catch {
      // no origin in the source checkout: nothing to mirror
    }
    git("add", "-A");
    git("commit", "-q", "-m", "removal tree");
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = await makeRemovalTree(parseArgs(process.argv.slice(2)));
  console.log(out);
}
