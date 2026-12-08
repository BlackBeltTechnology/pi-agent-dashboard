// Shared fixtures for frontmatter-indexing tests (blocking + budget files).
// See change: migrate-budget-assertions (B-kb-06, B-kb-07).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteFtsStore } from "../../sqlite-store.js";

const tmps: string[] = [];

export function mkdir(): string {
  const d = mkdtempSync(join(tmpdir(), "kb-fm-"));
  tmps.push(d);
  return d;
}

export function md(dir: string, name: string, content: string): void {
  const abs = join(dir, name);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, content);
}

export function freshStore(): SqliteFtsStore {
  const s = new SqliteFtsStore(":memory:");
  s.init();
  return s;
}

/** Remove every dir made by `mkdir()`; call from `afterEach`. */
export function cleanupTmps(): void {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
}
