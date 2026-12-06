// The cached fixture index of this repo, as `packages/kb/eval/run-fixtures.ts` builds it
// (`<tmpdir>/kb-eval-fixture-index/index.db`, root id `repo`). Reused when present; otherwise built the same way
// (minutes of wall time) into a temp name and renamed into place, so a concurrent reader never sees a partial file.
// See change: context-manager-kernel (task 9.1).
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, indexSource, SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
export const CACHE_DIR = join(tmpdir(), "kb-eval-fixture-index");
export const CACHE_DB = join(CACHE_DIR, "index.db");

/** The cached index's path; builds it first when absent. Returns the build time in ms (0 when reused). */
export async function ensureFixtureIndex(): Promise<number> {
  if (existsSync(CACHE_DB)) return 0;
  mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = join(CACHE_DIR, `index.db.tmp-${process.pid}`);
  const t0 = performance.now();
  const store = new SqliteFtsStore(tmp);
  store.init();
  try {
    await indexSource(store, { root: "repo", dir: REPO }, { indexAgentsFiles: true, includeSourceMarkdown: true, exclude: [...DEFAULTS.exclude, "**/.worktrees/**", "**/dist/**"] });
  } finally {
    store.close();
  }
  if (existsSync(CACHE_DB)) rmSync(tmp, { force: true }); // a concurrent builder won
  else renameSync(tmp, CACHE_DB);
  return performance.now() - t0;
}

/** A private copy of the cached index (the tools open and may write it), at `to`. */
export function copyFixtureIndex(to: string): void {
  copyFileSync(CACHE_DB, to);
  for (const suffix of ["-wal", "-shm"]) if (existsSync(CACHE_DB + suffix)) copyFileSync(CACHE_DB + suffix, to + suffix);
}
