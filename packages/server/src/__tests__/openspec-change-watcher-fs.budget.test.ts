/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * fires onChange within 1 s when tasks.md is written (spec `server-openspec-polling`: `pollOne` within 1 second of the
 * write; the spec linkage is to the watcher callback). Timed copy of the case in `openspec-change-watcher-fs.test.ts`,
 * which keeps the callback outcome with a wait under the package testTimeout. Real `fs.watch`; no env gate here.
 * See change: migrate-budget-assertions.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { createOpenSpecChangeWatcher } from "../openspec/openspec-change-watcher.js";

function mkTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "openspec-watcher-"));
}

function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`timeout after ${timeoutMs}ms`));
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

describe("OpenSpecChangeWatcher (real fs.watch) — latency", () => {
  it("fires onChange within 1s when tasks.md is written", async () => {
    const cwd = mkTmpDir();
    const changesDir = path.join(cwd, "openspec", "changes", "demo");
    fs.mkdirSync(changesDir, { recursive: true });
    const tasksPath = path.join(changesDir, "tasks.md");
    fs.writeFileSync(tasksPath, "## Tasks\n- [ ] one\n");

    const calls: string[] = [];
    const watcher = createOpenSpecChangeWatcher({
      onChange: (c) => calls.push(c),
      debounceMs: 50,
    });
    watcher.attach(cwd);

    // Wait a beat so the watcher has actually subscribed.
    await new Promise((r) => setTimeout(r, 100));

    fs.writeFileSync(tasksPath, "## Tasks\n- [x] one\n");

    try {
      await waitFor(() => calls.length >= 1, 1000);
    } finally {
      watcher.detachAll();
      fs.rmSync(cwd, { recursive: true, force: true });
    }
    expect(calls).toEqual([cwd]);
  });
});
