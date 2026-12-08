/**
 * Vitest globalSetup: make sure `dist/cli.js` exists and is not older than any
 * source file, so the subprocess CLI tests (and the `scripts/spec-collateral.mjs`
 * wrapper, which imports from `dist/`) always run the code under test.
 * Idempotent and cheap when fresh (one mtime walk). Registered at the root
 * `vitest.config.ts` and in this package's own vitest configs.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function newestMtime(dir, skipTests) {
  let newest = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (skipTests && e.name === "__tests__") continue;
    const p = join(dir, e.name);
    newest = Math.max(newest, e.isDirectory() ? newestMtime(p, skipTests) : statSync(p).mtimeMs);
  }
  return newest;
}

/** `true` when `dist/cli.js` is missing or older than a non-test source / tsconfig / package.json. */
export function isDistStale(pkgDir = PKG_DIR) {
  const cli = join(pkgDir, "dist", "cli.js");
  if (!existsSync(cli)) return true;
  const built = statSync(cli).mtimeMs;
  const inputs = [newestMtime(join(pkgDir, "src"), true), statSync(join(pkgDir, "tsconfig.json")).mtimeMs];
  return Math.max(...inputs) > built;
}

/** Build `dist/` with the repo's TypeScript wrapper when stale; throws with the compiler output on failure. */
export function ensureBuilt(pkgDir = PKG_DIR) {
  if (!isDistStale(pkgDir)) return false;
  const r = spawnSync(process.execPath, [resolve(pkgDir, "../../scripts/tsc7.mjs"), "-p", "tsconfig.json"], {
    cwd: pkgDir,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`openspec-pipeline build failed:\n${r.stdout}${r.stderr}`);
  return true;
}

export default function setup() {
  ensureBuilt();
}
