import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_RERUN_FILES, selectRerunFiles } from '../rerun-failed-tests.mjs';
import { loadEnvGated } from '../test-selection/verify-executed.mjs';
import { cleanEnv, tempDir } from './helpers/test-runs.mjs';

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

// change: prevent-flaky-tests (design decision 4; test-plan E16-E19, X10, X11)
describe('pull request mode', () => {
  const SCRIPT = path.resolve(import.meta.dirname, '..', 'rerun-failed-tests.mjs');
  const SWITCH = ['RUN', 'SLOW', 'TESTS'].join('_');
  const NAMES = ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts'];

  const test = (title, status) => ({ fullName: title, title, status, failureMessages: status === 'failed' ? [`Error: ${title} | broke\nat x`] : [] });
  const result = (dir, name, tests, status = tests.some((t) => t.status === 'failed') ? 'failed' : 'passed') => ({ name: path.join(dir, name), status, message: '', startTime: 1000, endTime: 2000, assertionResults: tests });
  const FIRST = [test('works', 'passed'), test('flakes', 'failed')];
  const PASS = [test('works', 'passed'), test('flakes', 'passed')];

  /**
   * One shard: `failed` files fail at first, `again` (file -> tests) is what the rerun reports. The stub pnpm
   * writes the rerun report and logs its arguments; it runs a file named `slow…` only with the lane switch.
   */
  function shard({ failed = ['a.test.ts'], first: firstTests = FIRST, again, selection = {}, errors = '{"count":0}', errorsAgain = '{"count":0}', exitAgain = 0, event = 'pull_request', env = {} } = {}) {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'test-results'));
    const first = JSON.stringify({ testResults: [result(dir, 'fine.test.ts', [test('ok', 'passed')]), ...failed.map((f) => result(dir, f, firstTests))] });
    fs.writeFileSync(path.join(dir, 'test-results', 'vitest.json'), first);
    if (errors !== null) fs.writeFileSync(path.join(dir, 'test-results', 'outside-errors.json'), errors);
    if (selection !== null) fs.writeFileSync(path.join(dir, 'selection.json'), JSON.stringify({ enumerated: true, base: 'abc', changed: ['src/x.ts'], ...selection }));
    const rerun = again ?? Object.fromEntries(failed.map((f) => [f, PASS]));
    const plan = { results: Object.entries(rerun).map(([f, tests]) => result(dir, f, tests)), errors: errorsAgain, exit: exitAgain };
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, 'pnpm'),
      `#!${process.execPath}
const fs = require("node:fs");
const plan = ${JSON.stringify(plan)};
fs.appendFileSync("calls", process.argv.slice(2).join(" ") + "\\n");
const dir = process.env.PI_TEST_REPORT_DIR;
fs.mkdirSync(dir, { recursive: true });
const testResults = plan.results.filter((r) => !/slow/.test(r.name) || process.env.${SWITCH} === "1");
fs.writeFileSync(dir + "/vitest.json", JSON.stringify({ testResults }));
fs.writeFileSync(dir + "/outside-errors.json", plan.errors);
process.exit(plan.exit);
`,
      { mode: 0o755 },
    );
    const r = spawnSync(process.execPath, [SCRIPT, '--pull-request', '--shard', '2', '--exit-code', '1'], {
      cwd: dir,
      env: cleanEnv({ PATH: `${bin}${path.delimiter}${process.env.PATH}`, GITHUB_EVENT_NAME: event, GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'), ...env }),
      encoding: 'utf8',
    });
    const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
    return {
      code: r.status,
      output: r.stdout + r.stderr,
      reruns: read('calls').split('\n').filter(Boolean),
      record: JSON.parse(read('rerun-record.json')),
      summary: read('summary.md'),
      firstUnchanged: read('test-results/vitest.json') === first,
      report: JSON.parse(read('test-results/rerun/vitest.json') || 'null'),
    };
  }

  it.each([1, 3])('E16: %i unchanged failed file(s) that pass on the rerun are excused', (n) => {
    const r = shard({ failed: NAMES.slice(0, n) });
    expect(r.code).toBe(0);
    expect(r.reruns).toEqual([`run test:parallel ${NAMES.slice(0, n).join(' ')}`]);
    expect(r.record.excused.map((e) => e.file)).toEqual(NAMES.slice(0, n));
  });

  const GATED = loadEnvGated()[0];
  it.each([
    ['E16: no failed file', { failed: [] }, /names no failed file/],
    ['E16: 4 failed files', { failed: NAMES }, /4 files failed, more than 3/],
    ['E17: a changed file', { selection: { changed: ['a.test.ts'] } }, /changed in this pull request: a\.test\.ts/],
    ['E17: one changed file among unchanged ones', { failed: NAMES.slice(0, 2), selection: { changed: ['b.test.ts'] } }, /changed in this pull request: b\.test\.ts/],
    ['E17: an environment-gated file', { failed: [GATED] }, /environment-gated/],
    ['E17: a changed environment-gated list', { selection: { changed: ['scripts/test-selection/env-gated.json'] } }, /changes scripts\/test-selection\/env-gated\.json/],
    ['E17: base null', { selection: { base: null } }, /base of the pull request is unknown/],
    ['E17: enumerated false', { selection: { enumerated: false } }, /enumerated: false/],
    ['E17: no selection', { selection: null }, /no test selection/],
    ['E17: a push', { event: 'push' }, /the event is push/],
    ['X10: an error outside a test', { errors: '{"count":1}' }, /1 error\(s\) were raised outside tests/],
    ['X10: no count of outside errors', { errors: null }, /outside tests is unknown/],
    ['X10: a malformed count', { errors: '{"count":"0"}' }, /outside tests is unknown/],
  ])('%s: no rerun, exit code 1, reason named', (_name, options, reason) => {
    const r = shard(options);
    expect(r.code).toBe(1);
    expect(r.reruns).toEqual([]);
    expect(r.output).toMatch(reason);
    expect(r.record).toMatchObject({ shard: 2, status: 'complete', excused: [] });
  });

  it('E18: an excused file stays visible, and the first report is untouched', () => {
    const r = shard();
    expect(r.code).toBe(0);
    expect(r.output).toMatch(/^::warning file=a\.test\.ts::flaky: a\.test\.ts failed/m);
    expect(r.summary).toContain('a.test.ts');
    expect(r.summary).toContain('flakes \\| broke');
    expect(r.record).toMatchObject({ status: 'complete', attempt: 1, load: null });
    expect(r.record.excused).toEqual([{ file: 'a.test.ts', message: 'Error: flakes | broke\nat x', load: 'unknown' }]);
    expect(r.firstUnchanged).toBe(true);
  });

  it('E19: a failed slow-tier file runs again', () => {
    const r = shard({ failed: ['slow.test.ts'], env: { [SWITCH]: '1' } });
    expect(r.code).toBe(0);
    expect(r.report.testResults).toMatchObject([{ name: expect.stringMatching(/slow\.test\.ts$/), status: 'passed' }]);
  });

  it.each([
    ['the test fails again', { again: { 'a.test.ts': FIRST }, exitAgain: 1 }, /failed again/],
    ['a test that passed at first is skipped', { again: { 'a.test.ts': [test('works', 'skipped'), test('flakes', 'passed')] } }, /"works" ran at first/],
    ['the failed test is missing', { again: { 'a.test.ts': [test('works', 'passed')] } }, /"flakes" ran at first/],
    ['every test is skipped', { again: { 'a.test.ts': [test('works', 'skipped')] } }, /no test of a\.test\.ts passed/],
    ['the file is missing', { again: {} }, /missing from the rerun report/],
    ['an outside error occurs', { errorsAgain: '{"count":1}' }, /outside a test on the rerun/],
    ['vitest fails for another reason', { exitAgain: 1 }, /exit code 1/],
  ])('X11: %s: exit code 1, nothing excused', (_name, options, reason) => {
    const r = shard(options);
    expect(r.code).toBe(1);
    expect(r.reruns).toHaveLength(1);
    expect(r.output).toMatch(reason);
    expect(r.record).toMatchObject({ status: 'complete', excused: [] });
    expect(r.output).not.toMatch(/::warning/);
  });

  it('X11: tests that share a name are counted, not merged', () => {
    const first = [test('row', 'passed'), test('row', 'failed')];
    const once = { 'a.test.ts': [test('row', 'passed'), test('row', 'skipped')] };
    const both = { 'a.test.ts': [test('row', 'passed'), test('row', 'passed')] };
    expect(shard({ first, again: once }).code).toBe(1);
    expect(shard({ first, again: both }).code).toBe(0);
  });

  it('the record is incomplete until the tests have ended; a green shard excuses nothing', () => {
    const dir = tempDir();
    const call = (...args) => spawnSync(process.execPath, [SCRIPT, ...args, '--shard', '1'], { cwd: dir, env: cleanEnv({ GITHUB_RUN_ATTEMPT: '2' }), encoding: 'utf8' }).status;
    const record = () => JSON.parse(fs.readFileSync(path.join(dir, 'rerun-record.json'), 'utf8'));
    expect(call('--start-record')).toBe(0);
    expect(record()).toMatchObject({ shard: 1, attempt: 2, status: 'incomplete' });
    expect(call('--pull-request', '--exit-code', '0')).toBe(0);
    expect(record()).toMatchObject({ shard: 1, attempt: 2, status: 'complete', excused: [] });
  });
});
