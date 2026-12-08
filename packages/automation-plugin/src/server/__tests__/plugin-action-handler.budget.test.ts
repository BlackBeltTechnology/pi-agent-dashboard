/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * plugin_action `run` admission + dispatch latency (test-plan #P4). The admit/dispatch outcome stays
 * covered by the X3/X4/S-cases of the blocking `plugin-action-handler.test.ts`.
 * See change: migrate-budget-assertions (B-automation-04).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setup } from "./helpers/plugin-action-setup.js";

const tmpDirs: string[] = [];
function tmpDir(): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "auto-pa-")));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("automation plugin_action handler budget", () => {
  it("P4: admission + dispatch stays well under 50 ms p95 per request", async () => {
    const cwd = tmpDir();
    const { handler, logger } = await setup([cwd]);
    const samples: number[] = [];
    for (let i = 0; i < 200; i++) {
      const before = logger.info.mock.calls.length;
      const t0 = performance.now();
      handler({ pluginId: "automation", action: "run", payload: { name: "a", scope: "folder", cwd } });
      await vi.waitFor(() => expect(logger.info.mock.calls.length).toBeGreaterThan(before), { interval: 1 });
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(50);
  });
});
