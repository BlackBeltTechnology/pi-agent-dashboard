/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Installer `--check` latency (add-apple-tools-imcp-plugin test-plan #P1, #P2). The blocking
 * `install.test.ts` keeps the functional outcome (`runInstaller(env, { check: true })` states; a non-macOS
 * check spawns nothing).
 * See change: migrate-budget-assertions (B-apple-01, B-apple-02).
 */
import { describe, expect, it } from "vitest";
import { runInstaller } from "../install.js";
import { DEFAULT_SERVER, makeEnv } from "./helpers/install-env.js";

describe("performance", () => {
  it("#P1: 100 macOS checks p95 < 200ms", () => {
    const env = makeEnv({ pathExists: (p) => p === DEFAULT_SERVER });
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      runInstaller(env, { check: true });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[94]).toBeLessThan(200);
  });

  it("#P2: 100 non-macOS checks p95 < 5ms AND 0 subprocesses", () => {
    let subprocs = 0;
    const env = makeEnv({
      platform: "linux",
      probeOsVersion: () => {
        subprocs++;
        return "15.3";
      },
      brewPath: () => {
        subprocs++;
        return "/x/brew";
      },
      runBrewCask: () => {
        subprocs++;
        return { code: 0, stderr: "" };
      },
    });
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      runInstaller(env, { check: true });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[94]).toBeLessThan(5);
    expect(subprocs).toBe(0);
  });
});
