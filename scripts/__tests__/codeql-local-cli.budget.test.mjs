/**
 * Budget lane: a 400-entry `--check-baseline-diff` is static and fast (test-plan #P1). Named
 * `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every blocking run; the nightly
 * `budget` job sets RUN_BUDGET_TESTS=1. No env gate. Spawns the real script against the fake
 * `codeql` harness.
 *
 * Split from `codeql-local-cli.test.mjs` (B-scripts-05), whose blocking copy keeps the exit-0 and
 * "no codeql call" assertions without the wall-clock bound.
 *
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import { baselineOf, entry, git, makeRepo, run, writeBaselineFile } from "./fixtures/codeql-harness.mjs";

const PI = "js/path-injection";
const BASELINE = "codeql-baseline.json";

describe("--check-baseline-diff budget (#P1)", () => {
  it("#P1 a 400-entry diff is static and fast", () => {
    const repo = makeRepo();
    const mk = (n) => Array.from({ length: n }, (_, i) => entry(PI, `f${i}.ts`, `${i.toString(16)}:1`, 2, "false-positive: x"));
    writeBaselineFile(repo, baselineOf(mk(400)));
    git(repo.dir, ["add", BASELINE]);
    git(repo.dir, ["commit", "-q", "-m", "baseline"]);
    writeBaselineFile(repo, baselineOf(mk(400).map((e, i) => (i < 50 ? { ...e, count: 1 } : e))));
    const t = performance.now();
    const r = run(repo, ["--check-baseline-diff", "HEAD"]);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.status).toBe(0);
    expect(r.calls).toHaveLength(0);
  });
});
