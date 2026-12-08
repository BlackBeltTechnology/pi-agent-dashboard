/**
 * A-21 (test-plan): a complexity-only case moves whole into its `*.budget.test.ts`
 * sibling; the anti-vacuity partners of a performance case move with it.
 *
 * Reads the real tree (source text only, nothing is executed): `redaction.test.ts` /
 * `redaction.budget.test.ts` (B-shared-19 ReDoS, bound `200` unchanged) and
 * `display-fit-perf.test.ts` / `display-fit-perf.budget.test.ts` (perf case plus the
 * X1, E1, E2, X2 partners).
 *
 * See change: migrate-budget-assertions (tasks 5.1, 4.1; design D3).
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

const read = (rel) => (existsSync(join(REPO_ROOT, rel)) ? readFileSync(join(REPO_ROOT, rel), 'utf8') : null);

describe('A-21: whole moves and anti-vacuity partners follow their performance case', () => {
  const REDACTION_BLOCKING = 'packages/shared/src/__tests__/redaction.test.ts';
  const REDACTION_BUDGET = 'packages/shared/src/__tests__/redaction.budget.test.ts';
  const ReDoS_TITLE = '1 MB of BEGIN-without-KEY headers redacts < 200 ms';

  it('the B-shared-19 ReDoS case is in the budget file with 200 unchanged and in no blocking file', () => {
    const budget = read(REDACTION_BUDGET);
    expect(budget, `${REDACTION_BUDGET} exists`).not.toBeNull();
    expect(budget).toContain(ReDoS_TITLE);
    expect(budget).toMatch(/toBeLessThan\(200\)/);
    expect(read(REDACTION_BLOCKING)).not.toContain(ReDoS_TITLE);
    expect(read(REDACTION_BLOCKING)).not.toContain('linear time on adversarial input');
  });

  const DISPLAY_BLOCKING = 'packages/server/src/attachments/__tests__/display-fit-perf.test.ts';
  const DISPLAY_BUDGET = 'packages/server/src/attachments/__tests__/display-fit-perf.budget.test.ts';
  const PERF_AND_PARTNERS = [
    'P1: fitting one large image keeps event-loop lag within budget',
    'E1: the budget sits strictly above the worst observed contention',
    'E2: the budget sits strictly below the smallest regression signal',
    'X1: a forced on-loop fallback blows the budget',
    'X2: the fallback anchor uses the production pool size, not the default',
  ];

  it.each(PERF_AND_PARTNERS)('display-fit-perf case "%s" is in the budget file and not in the blocking file', (title) => {
    const budget = read(DISPLAY_BUDGET);
    expect(budget, `${DISPLAY_BUDGET} exists`).not.toBeNull();
    expect(budget).toContain(title);
    expect(read(DISPLAY_BLOCKING) ?? '').not.toContain(title);
  });
});
