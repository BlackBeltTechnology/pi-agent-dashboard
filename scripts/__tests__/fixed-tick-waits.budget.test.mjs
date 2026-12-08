/**
 * Budget lane: the fixed-tick analyser stays negligible over the real client suite (test-plan P3).
 * Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every blocking run; the nightly
 * `budget` job sets RUN_BUDGET_TESTS=1. No env gate.
 *
 * Moved whole from `fixed-tick-waits.test.mjs` (B-scripts-10); that file's sibling cases assert the
 * zero-violation and non-trivial-scan outcomes.
 *
 * See change: migrate-budget-assertions.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeFixedTickWaits, REPO_ROOT } from '../check-fixed-tick-waits.mjs';

const CLIENT_SRC = join(REPO_ROOT, 'packages', 'client', 'src');

describe('client suite compliance budget (P3)', () => {
  it('analyze wall-clock stays negligible (P3, < 2 s)', () => {
    const start = performance.now();
    analyzeFixedTickWaits(CLIENT_SRC);
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});
