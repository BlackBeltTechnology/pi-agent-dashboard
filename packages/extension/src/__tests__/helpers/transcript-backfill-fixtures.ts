/**
 * Fixtures for the transcript-backfill suites: a per-test temp dir (`setupBackfillDir()` registers the hooks;
 * `dir`/`file` are live bindings they reassign) and `writeLines`. Shared by `transcript-backfill.test.ts` and
 * its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-17).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";

export let dir: string;
export let file: string;

export const line = (i: number) => JSON.stringify({ i, timestamp: new Date(i * 1000).toISOString() });
export const writeLines = (n: number) => {
  fs.writeFileSync(file, `${Array.from({ length: n }, (_, i) => line(i)).join("\n")}\n`);
};

/** Call once at module level of a test file. */
export function setupBackfillDir(): void {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-backfill-"));
    file = path.join(dir, "session.jsonl");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
}
