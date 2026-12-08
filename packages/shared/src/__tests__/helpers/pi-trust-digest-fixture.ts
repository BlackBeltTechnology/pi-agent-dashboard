/**
 * Shared fixture of `pi-trust-resource-digest.test.ts` and `pi-trust-resource-digest.budget.test.ts`:
 * a realpath'd temp `root` with an empty `home` under it, and a `write` that creates parents.
 * See change: migrate-budget-assertions (B-shared-14).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Create the temp root and its `home`; the caller removes `root` in `afterEach`. */
export function makeDigestRoot(): { root: string; home: string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-trust-digest-")));
  const home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  return { root, home };
}

/** Write `content` to `file` (creating parents) and optionally pin its mtime. */
export function write(file: string, content: string, mtime?: Date): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (mtime) fs.utimesSync(file, mtime, mtime);
}
