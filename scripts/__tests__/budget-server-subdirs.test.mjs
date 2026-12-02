/**
 * A-20 (group 4 half) / A-32 support, static checks on the real tree: `fit-worker-pool-fallback.test.ts` (M-srvd-02, a
 * worker thread) no longer races `fit()` against a 2 s `"HUNG"` timer; the hang is detected by the case's own
 * `testTimeout`, the outcome (`settled`) is still asserted, and no `LIVENESS_ALLOW` entry or budget file exists for it.
 *
 * See change: migrate-budget-assertions (tasks 4.3, 4.A-32; design D2, D7).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../check-budget-assertions.mjs';

const FIT = 'packages/server/src/attachments/__tests__/fit-worker-pool-fallback.test.ts';

describe('A-20: fit-worker-pool-fallback (M-srvd-02) holds no race against a timer', () => {
  const src = readFileSync(join(REPO_ROOT, FIT), 'utf8');
  const at = src.indexOf('a fit after dispose must settle, not hang');

  it('asserts the settled outcome and has no HUNG race, Date.now()/performance.now() or Promise.race', () => {
    expect(at).toBeGreaterThan(-1);
    expect(src).not.toMatch(/["']HUNG["']/);
    expect(src).not.toMatch(/Date\.now\(\)|performance\.now\(\)|Promise\.race/);
    expect(src).toMatch(/\.toBe\("settled"\)/);
  });

  it('has no LIVENESS_ALLOW entry and no budget sibling', () => {
    const guard = readFileSync(join(REPO_ROOT, 'scripts/check-budget-assertions.mjs'), 'utf8');
    expect(guard.includes(FIT)).toBe(false);
    expect(() => readFileSync(join(REPO_ROOT, FIT.replace('.test.ts', '.budget.test.ts')))).toThrow(/ENOENT/);
  });
});
