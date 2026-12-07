// Keep kb index binaries out of git by default. Every writer open of a DB file
// drops a dir-local `.gitignore` entry `/<base>*` next to it, covering the DB,
// its WAL `-wal`/`-shm` sidecars and first-index `<base>.tmp-<pid>` builds —
// whether or not `kb init` ever ran. Best-effort: never fails an index.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Ensure `<dirname(dbPath)>/.gitignore` ignores the DB and its sidecars. */
export function ensureDbGitignored(dbPath: string): void {
  if (dbPath === ":memory:" || dbPath.startsWith("file:")) return;
  const base = basename(dbPath).replace(/\.tmp-\d+$/, "");
  if (!base) return;
  const entry = `/${base}*`;
  const giPath = join(dirname(dbPath), ".gitignore");
  try {
    const existing = existsSync(giPath) ? readFileSync(giPath, "utf8") : "";
    if (existing.split(/\r?\n/).some((l) => l.trim() === entry)) return;
    const sep = existing && !existing.endsWith("\n") ? "\n" : "";
    appendFileSync(giPath, `${sep}# kb knowledge base index (generated binaries)\n${entry}\n`);
  } catch {
    // read-only dir etc. — gitignoring is a convenience, not a correctness gate
  }
}
