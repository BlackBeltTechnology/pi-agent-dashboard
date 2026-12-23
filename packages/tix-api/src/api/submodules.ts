/** Paths of the repository's submodules, nested ones included, and of the openspec changes in all of them. */
import type { Operation } from "./operation.js";

const MAX_DEPTH = 5;

const isPlain = (path: string): boolean => path !== "" && !path.startsWith("/") && !path.split("/").some((s) => s === "" || s === "." || s === "..");

/** Repo-relative paths. `.gitmodules` is repo content, so a path that leaves the repository is dropped. */
export async function submodulePaths(op: Operation, prefix = "", depth = 0): Promise<string[]> {
  if (!op.isGit || depth > MAX_DEPTH || op.seams.fs.stat(op.path(`${prefix}.gitmodules`))?.type !== "file") return [];
  const args = ["config", "-z", "-f", op.path(`${prefix}.gitmodules`), "--get-regexp", "^submodule\\..*\\.path$"];
  const { stdout, code } = await op.git(args);
  if (code !== 0) return [];
  const own = stdout
    .toString("utf8")
    .split("\0")
    .map((entry) => entry.slice(entry.indexOf("\n") + 1))
    .filter(isPlain)
    .map((path) => `${prefix}${path}`)
    .filter((path) => op.seams.fs.stat(op.path(path))?.type === "directory");
  const nested: string[] = [];
  for (const path of own) nested.push(...(await submodulePaths(op, `${path}/`, depth + 1)));
  return [...own, ...nested];
}

/** Directories of openspec changes, active and archived. */
export async function changeDirectories(op: Operation): Promise<{ active: string[]; archived: string[] }> {
  const { fs } = op.seams;
  const directories = (path: string): string[] => {
    if (fs.stat(op.path(path))?.type !== "directory") return [];
    return fs.list(op.path(path)).map((name) => `${path}/${name}`).filter((p) => fs.stat(op.path(p))?.type === "directory");
  };
  const active: string[] = [];
  const archived: string[] = [];
  for (const prefix of ["", ...(await submodulePaths(op)).map((p) => `${p}/`)]) {
    const root = `${prefix}openspec/changes`;
    active.push(...directories(root).filter((p) => p !== `${root}/archive`));
    archived.push(...directories(`${root}/archive`));
  }
  return { active, archived };
}
