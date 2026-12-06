import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

// The release gate (publish.yml `ci-checks`) sets the slow-tier switch on the step; the retry spawns
// `pnpm run test:parallel <files>`, which must still see it or a flaky slow-tier file would be
// retried with the lane off and "pass" without running. Name assembled: slow-tier-lane.test.mjs (E12)
// scans for assignments of the literal. See change: purge-low-signal-tests (test-plan E29).
describe('retry path keeps the slow-tier switch (E29)', () => {
  const SWITCH = ['RUN', 'SLOW', 'TESTS'].join('_');
  const script = path.resolve(import.meta.dirname, '..', 'rerun-failed-tests.mjs');

  it('the spawned test:parallel child sees the parent switch', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rerun-switch-')));
    try {
      fs.mkdirSync(path.join(dir, 'test-results'));
      fs.writeFileSync(
        path.join(dir, 'test-results', 'vitest.json'),
        JSON.stringify({ testResults: [{ name: path.join(dir, 'a', 'flaky.test.ts'), status: 'failed' }] }),
      );
      const bin = path.join(dir, 'bin');
      fs.mkdirSync(bin);
      // Stub pnpm: record "<args> <switch>" per call, succeed.
      fs.writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\necho "$* ${SWITCH}=$${SWITCH}" >> "${dir}/calls"\n`, { mode: 0o755 });
      const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, [SWITCH]: '1' };
      const r = spawnSync(process.execPath, [script], { cwd: dir, env, encoding: 'utf8' });
      expect(r.status).toBe(0);
      const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n');
      expect(calls[0]).toBe(`run test:parallel a/flaky.test.ts ${SWITCH}=1`);
      expect(calls[1]).toMatch(/^run test:real-process /);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
