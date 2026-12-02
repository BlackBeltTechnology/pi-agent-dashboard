/**
 * Shared fixtures for the real-reindex-worker tests: a temp KB with N markdown files per source, the db path of
 * a cwd, and an initialised empty store (forces the in-place path). Used by `reindex-worker.test.ts` and
 * `reindex-worker.budget.test.ts`. The consumer kills `kids` and removes `cleanup` in its own `afterEach`.
 * See change: migrate-budget-assertions.
 */
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";

/** Temp paths created by `makeKb`. */
export const cleanup: string[] = [];
/** Child processes the test spawned; killed by the consumer's `afterEach`. */
export const kids: ChildProcess[] = [];

const SECTION = "Body text comfortably longer than the hundred character minimum so every section stays its own chunk in the index.";
/** `n` markdown files of 16 `##` sections each (≈ 20 ms of indexing per file — enough to cancel mid-run). */
function writeDocs(cwd: string, ref: string, n: number): void {
  mkdirSync(join(cwd, ref), { recursive: true });
  for (let i = 0; i < n; i++) {
    const sections = Array.from({ length: 16 }, (_, k) => `## ${ref} ${i} section ${k}\n\n${SECTION} ${ref}-${i}-${k}\n`).join("\n");
    writeFileSync(join(cwd, ref, `f${i}.md`), `# ${ref} ${i}\n\n${sections}`);
  }
}
export function makeKb(sources: Record<string, number>): string {
  const cwd = mkdtempSync(join(tmpdir(), "kb-rworker-"));
  cleanup.push(cwd);
  for (const [ref, n] of Object.entries(sources)) writeDocs(cwd, ref, n);
  mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: Object.keys(sources).map((ref) => ({ kind: "filesystem", ref })) }));
  return cwd;
}
export const dbOf = (cwd: string) => loadConfig(cwd).dbAbsPath;
/** An existing, initialised, empty store — forces the in-place path. */
export function seedEmptyDb(cwd: string): void {
  mkdirSync(join(dbOf(cwd), ".."), { recursive: true });
  const s = new SqliteFtsStore(dbOf(cwd));
  s.init();
  s.close();
}
