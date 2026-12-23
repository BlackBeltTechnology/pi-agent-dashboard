/** Paths of the repository's submodules, nested ones included, and of the openspec changes in all of them. */
import { isAbsolute } from "node:path";
import type { Operation } from "./operation.js";

const MAX_DEPTH = 5;

/** An entry of that type inside the repository: no symlink stands for it or for a directory above it. */
export function isOwn(op: Operation, path: string, type: "file" | "directory"): boolean {
  const { fs } = op.seams;
  const segments = path.split("/");
  const above = segments.slice(1).every((_, i) => fs.stat(op.path(segments.slice(0, i + 1).join("/")))?.type === "directory");
  return above && fs.stat(op.path(path))?.type === type;
}

const isPlain = (path: string): boolean => path !== "" && !path.includes("\\") && !isAbsolute(path) && !path.split("/").some((s) => s === "" || s === "." || s === "..");

/** Repo-relative paths. `.gitmodules` is repo content, so a path that leaves the repository is dropped. */
export async function submodulePaths(op: Operation, prefix = "", depth = 0): Promise<string[]> {
  if (!op.isGit || depth > MAX_DEPTH || !isOwn(op, `${prefix}.gitmodules`, "file")) return [];
  const args = ["config", "-z", "-f", op.path(`${prefix}.gitmodules`), "--get-regexp", "^submodule\\..*\\.path$"];
  const { stdout, code } = await op.git(args);
  if (code !== 0) return [];
  const listed = stdout
    .toString("utf8")
    .split("\0")
    .map((entry) => entry.slice(entry.indexOf("\n") + 1))
    .filter(isPlain);
  // Without repeats: each one would be searched again, on every level below.
  const own = [...new Set(listed)].map((path) => `${prefix}${path}`).filter((path) => isOwn(op, path, "directory"));
  const nested: string[] = [];
  for (const path of own) nested.push(...(await submodulePaths(op, `${path}/`, depth + 1)));
  return [...own, ...nested];
}

/** Directories of openspec changes, active and archived. */
export async function changeDirectories(op: Operation): Promise<{ active: string[]; archived: string[] }> {
  const { fs } = op.seams;
  const directories = (path: string): string[] => {
    if (!isOwn(op, path, "directory")) return [];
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
