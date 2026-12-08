/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 warm rebuild budget — the dependency graph recompute without probe mtimes stays under 60 ms (median) and with
 * the probe mtimes under 20 ms (median; spec `openspec-change-dependencies`). Moved from
 * `openspec-poll-worker-dependencies.test.ts`; the no-per-change-syscall outcome stays blocking there.
 * See change: migrate-budget-assertions.
 */
import * as fs from "node:fs";
import fsp from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDependencyInputCache, computeDependencies } from "../openspec/openspec-dependency-inputs.js";
import { probeTrackedPaths } from "../openspec/openspec-poll-fs-helpers.js";
import { backdate, mkTmpCwd, seed100 } from "./helpers/status-all-fixture.js";

let cwd: string;
let openspecDir: string;

beforeEach(() => {
  clearDependencyInputCache();
  cwd = mkTmpCwd("poll-deps");
  openspecDir = path.join(cwd, "openspec");
});
afterEach(() => {
  fs.rmSync(cwd, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("#P1 warm rebuild budget", () => {
  it("without probe mtimes (per-file stats only) a recompute stays well bounded", async () => {
    const names = seed100(cwd);
    await computeDependencies(openspecDir, names); // cold, fills the cache
    const times: number[] = [];
    for (let run = 0; run < 20; run++) {
      const file = path.join(openspecDir, "changes", names[run * 3 % 100], "proposal.md");
      fs.appendFileSync(file, `edit ${run}\n`);
      const t0 = performance.now();
      const r = await computeDependencies(openspecDir, names);
      times.push(performance.now() - t0);
      expect(Object.keys(r.graph)).toHaveLength(100);
    }
    times.sort((a, b) => a - b);
    // Fallback path only (the poll always passes the probe's mtimes): one lstat/stat per input file.
    expect((times[9] + times[10]) / 2).toBeLessThan(60);
  });

  it("with the probe's per-change mtimes: median under 20 ms, and unchanged changes cost no per-change syscalls", async () => {
    const names = seed100(cwd);
    backdate(openspecDir);
    let probe = await probeTrackedPaths({ openspecDir, extras: null });
    await computeDependencies(openspecDir, names, probe.changes);

    // Nothing moved: only the archive listing and main-spec stats remain.
    const lstat = vi.spyOn(fsp, "lstat");
    const readdir = vi.spyOn(fsp, "readdir");
    await computeDependencies(openspecDir, names, probe.changes);
    expect(lstat).not.toHaveBeenCalled();
    expect(readdir.mock.calls.map((c) => String(c[0]))).toEqual([path.join(openspecDir, "changes", "archive")]);
    vi.restoreAllMocks();

    const times: number[] = [];
    for (let run = 0; run < 20; run++) {
      const file = path.join(openspecDir, "changes", names[run * 3 % 100], "proposal.md");
      fs.appendFileSync(file, `edit ${run}\n`);
      probe = await probeTrackedPaths({ openspecDir, extras: null }); // the gate probe, not part of the budget
      const t0 = performance.now();
      await computeDependencies(openspecDir, names, probe.changes);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect((times[9] + times[10]) / 2).toBeLessThan(20);
  });
});
