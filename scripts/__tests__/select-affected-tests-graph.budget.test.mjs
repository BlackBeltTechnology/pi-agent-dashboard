/**
 * Budget lane: the affected-test graph builder builds both configs and the literal index in under
 * 90 s (test-plan P1). Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every
 * blocking run; the nightly `budget` job sets RUN_BUDGET_TESTS=1. No env gate. Times its own build
 * through `helpers/build-test-index.mjs`.
 *
 * Moved whole from `select-affected-tests-graph.test.mjs` (B-scripts-13); the index-content cases
 * there cover the tree facts.
 *
 * See change: migrate-budget-assertions.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildIndex } from "./helpers/build-test-index.mjs";

let index;
let wallMs;

beforeAll(() => {
  ({ index, wallMs } = buildIndex());
}, 150_000);

describe("graph builder budget", () => {
  // 33-34 s on an idle CI runner (affected-only PR and nightly shards). In a FULL run the other
  // repo-scanning script tests (lint-ledger, async-semantics-guards) can share the shard and the
  // same build takes 63-68 s of wall clock, so the bound is a 3x-regression tripwire, not a
  // contention-free 60 s promise.
  it("P1: builds both configs and the literal index in under 90 s", () => {
    expect(wallMs).toBeLessThan(90_000);
    expect(Object.keys(index.tests).length).toBeGreaterThan(1500);
  });
});
