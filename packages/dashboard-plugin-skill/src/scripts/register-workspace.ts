/**
 * register-workspace.ts <plugin-dir-name>
 *
 * Idempotently registers packages/<plugin-dir-name> in the dashboard repo's
 * root package.json#workspaces array. No-op if already present (or if the
 * array uses the `packages/*` glob, which already covers all sub-dirs).
 *
 *   npx --yes tsx register-workspace.ts <plugin-dir-name>
 *
 * Atomic write via temp file + rename.
 * Node built-ins only: `npx tsx` does not install a skill's dependencies.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const hasOpenspecFolder = (dir: string): boolean =>
  fs.statSync(path.join(dir, "openspec"), { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Closest folder at or above `from` that holds `openspec/`, when it also has a package.json. */
function findMonorepoRoot(from: string): string {
  let dir = path.resolve(from);
  while (!hasOpenspecFolder(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  if (!hasOpenspecFolder(dir) || !fs.existsSync(path.join(dir, "package.json"))) {
    throw new Error("Not inside the dashboard monorepo (no openspec/ + package.json found)");
  }
  return dir;
}

/** Registers the plugin in the monorepo above `from`; returns the line to print. */
export function registerWorkspace(from: string, plugin: string): string {
  const pkgPath = path.join(findMonorepoRoot(from), "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { workspaces?: unknown };
  const workspaces = pkg.workspaces ?? [];
  if (!Array.isArray(workspaces)) throw new Error(`${pkgPath}: "workspaces" is not an array`);

  const target = `packages/${plugin}`;
  if (workspaces.includes("packages/*") || workspaces.includes(target)) {
    return `already covered (workspaces: ${JSON.stringify(workspaces)})`;
  }

  pkg.workspaces = [...workspaces, target];
  const tmpPath = `${pkgPath}.tmp.${process.pid}`;
  try {
    fs.writeFileSync(tmpPath, `${JSON.stringify(pkg, null, 2)}\n`);
    fs.renameSync(tmpPath, pkgPath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
  return `registered ${target}`;
}

function main(plugin: string | undefined): number {
  if (!plugin) {
    console.error("usage: register-workspace.ts <plugin-dir-name>");
    return 1;
  }
  try {
    console.log(registerWorkspace(process.cwd(), plugin));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
}

// Real paths, so a direct run is recognised behind a symlinked install too.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv[2]);
}
