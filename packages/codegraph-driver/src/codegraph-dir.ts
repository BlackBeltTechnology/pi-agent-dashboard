/**
 * The folder's own CodeGraph data directory name. CodeGraph honours `CODEGRAPH_DIR` only as a single
 * safe path segment (not `.`, no `..`, no separators, not absolute) and otherwise falls back to
 * `.codegraph` with a warning; this mirrors that rule so every module reads the same directory
 * CodeGraph writes (lock files, the db, the failure record) instead of hard-coding the literal.
 *
 * See change: codegraph-project-config-wizard (task 5.2).
 */
import path from "node:path";

export const DEFAULT_CODEGRAPH_DIR = ".codegraph";

/** `CODEGRAPH_DIR` when it is a single safe segment, else `.codegraph`. Read at call time. */
export function codegraphDirName(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.CODEGRAPH_DIR?.trim();
  if (!raw) return DEFAULT_CODEGRAPH_DIR;
  const invalid = raw === "." || raw.includes("..") || raw.includes("/") || raw.includes("\\") || path.isAbsolute(raw);
  return invalid ? DEFAULT_CODEGRAPH_DIR : raw;
}

/** `<cwd>/<codegraph dir>` — the folder's OWN directory; never an ancestor's. */
export function codegraphDir(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  return path.join(cwd, codegraphDirName(env));
}
