import { describe, expect, it } from 'vitest';
import { MAX_RERUN_FILES, selectRerunFiles } from '../rerun-failed-tests.mjs';

const ROOT = '/repo';
const file = (name, status) => ({ name: `${ROOT}/${name}`, status });

describe('selectRerunFiles (release-gate rerun-once)', () => {
  it('returns the failed files, repo-relative', () => {
    const report = { testResults: [file('a/x.test.ts', 'passed'), file('b/y.test.ts', 'failed'), file('c/z.test.tsx', 'failed')] };
    expect(selectRerunFiles(report, ROOT)).toEqual({ ok: true, files: ['b/y.test.ts', 'c/z.test.tsx'] });
  });

  it('refuses without a report (the failure happened before the suite ran)', () => {
    expect(selectRerunFiles(undefined, ROOT).ok).toBe(false);
    expect(selectRerunFiles({}, ROOT).ok).toBe(false);
  });

  it('refuses when no file failed (boundary check or real-process phase failed — not this suite)', () => {
    const res = selectRerunFiles({ testResults: [file('a/x.test.ts', 'passed')] }, ROOT);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/no failed files/);
  });

  it(`refuses more than ${MAX_RERUN_FILES} failed files (a real break, not a flake)`, () => {
    const many = Array.from({ length: MAX_RERUN_FILES + 1 }, (_, i) => file(`f${i}.test.ts`, 'failed'));
    const res = selectRerunFiles({ testResults: many }, ROOT);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/not a flake/);
    expect(selectRerunFiles({ testResults: many.slice(1) }, ROOT).ok).toBe(true);
  });
});
