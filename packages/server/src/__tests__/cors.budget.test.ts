/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * steady-state `liveTrustedNetworks()` read < 50 us per call. Moved from `cors.test.ts` (the "parse once" count
 * `configSnapshotParseCount() == 1` stays blocking there).
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liveTrustedNetworks, resetConfigSnapshot } from "../config-snapshot.js";

describe("live config reads (D15) — latency", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string;

  function writeConfig(value: unknown) {
    fs.writeFileSync(configFile, JSON.stringify(value));
    resetConfigSnapshot();
  }

  beforeEach(() => {
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-live-config-"));
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
    resetConfigSnapshot();
  });

  afterEach(() => {
    process.env.HOME = origHome;
    fs.rmSync(testDir, { recursive: true, force: true });
    resetConfigSnapshot();
  });

  it("keeps the steady-state read cheap", () => {
    writeConfig({ trustedNetworks: ["10.0.0.0/8"] });
    liveTrustedNetworks();
    const started = performance.now();
    const N = 10_000;
    for (let i = 0; i < N; i++) liveTrustedNetworks();
    const perCallUs = ((performance.now() - started) * 1000) / N;
    // Budget: a `statSync` is ~2 µs and a full read+parse ~25 µs. 50 µs leaves
    // headroom for a loaded CI box while still failing loudly if someone
    // reinstates a per-call read+parse.
    expect(perCallUs).toBeLessThan(50);
  });
});
