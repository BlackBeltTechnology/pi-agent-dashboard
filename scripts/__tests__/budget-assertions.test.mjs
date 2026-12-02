/**
 * Guard tests for `scripts/check-budget-assertions.mjs`.
 *
 * The guard lists budget assertions (upper bounds on a real-clock or memory
 * reading) still sitting in blocking test files. It is warn-only: nothing in
 * this change fails on a finding. These tests pin the classification rule
 * (design D4), the analysis and allow-list (D5) and the output/exit contract.
 *
 * Analyzer cases drive `analyzeBudgetAssertions` with fixture strings (it reads
 * no file system); CLI cases spawn the script over `mkdtemp` fixture trees with
 * `--root`, so nothing depends on the real tree's current content, except the
 * cases that cite the real tree on purpose (E27, E49, E50).
 *
 * See change: stabilize-blocking-test-lanes (test-plan E27, E35-E58, X3).
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyzeBudgetAssertions,
  LIVENESS_ALLOW,
  REPO_ROOT,
  runBudgetGuard,
  runCli,
} from '../check-budget-assertions.mjs';

const SCRIPT = join(REPO_ROOT, 'scripts', 'check-budget-assertions.mjs');
const SELF = 'scripts/__tests__/budget-assertions.test.mjs';

/** Track every fixture root this file creates so nothing leaks into /tmp. */
const fixtureRoots = [];

function makeFixtureTree(files) {
  const root = mkdtempSync(join(tmpdir(), 'budget-guard-'));
  fixtureRoots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

afterAll(() => {
  for (const root of fixtureRoots) {
    try {
      chmodSync(root, 0o700);
    } catch {}
    rmSync(root, { recursive: true, force: true });
  }
});

/** The spawned guard must not inherit the CI job's summary file. */
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY;
  return { ...env, ...extra };
}

function cli(args, env = cleanEnv()) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env, cwd: REPO_ROOT, timeout: 120_000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Analyze one fixture file (no allow-list unless given). */
function analyze(lines, { path = 'pkg/__tests__/x.test.ts', allow = [] } = {}) {
  return analyzeBudgetAssertions(path, `${lines.join('\n')}\n`, allow);
}
const budget = (res) => res.findings.filter((f) => f.kind === 'budget');

/** A fixture file with one budget case, used by the CLI cases. */
const ONE_BOUND = [
  'import { expect, it } from "vitest";',
  'it("is fast", () => {',
  '  const t0 = Date.now();',
  '  expect(Date.now() - t0).toBeLessThan(1000);',
  '});',
];
const TWO_BOUNDS = [
  ...ONE_BOUND,
  'it("is also fast", () => {',
  '  const s = performance.now();',
  '  expect(performance.now() - s).toBeLessThanOrEqual(50);',
  '});',
];

describe('classification: sources and forms', () => {
  it('E35: flags a process.memoryUsage() delta bound, with file and line', () => {
    const res = analyze([
      'import { expect, it } from "vitest";',
      'it("does not leak", () => {',
      '  const rss0 = process.memoryUsage().rss;',
      '  work();',
      '  expect(process.memoryUsage().rss - rss0).toBeLessThan(limit);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]).toMatchObject({ kind: 'budget', file: 'pkg/__tests__/x.test.ts', line: 5, caseTitle: 'does not leak' });
    expect(res.findings[0].form).toContain('process.memoryUsage()');
  });

  it('E36: flags a relative bound between two medians of performance.now() diffs', () => {
    const res = analyze([
      'it("status is not slower", async () => {',
      '  const statusTimes = [];',
      '  const nonStatusTimes = [];',
      '  for (let i = 0; i < 20; i++) {',
      '    const a = performance.now();',
      '    await status();',
      '    statusTimes.push(performance.now() - a);',
      '    const b = performance.now();',
      '    await nonStatus();',
      '    nonStatusTimes.push(performance.now() - b);',
      '  }',
      '  const statusMs = median(statusTimes);',
      '  const nonStatusMs = median(nonStatusTimes);',
      '  expect(nonStatusMs).toBeLessThan(statusMs * 1.25);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(14);
    expect(res.findings[0].form).toContain('relative');
  });

  it('E37: reads an assertion split over three lines as one statement, reported at the expect( line', () => {
    const res = analyze([
      'it("builds fast", () => {',
      '  const s = performance.now();',
      '  build();',
      '  const elapsed = performance.now() - s;',
      '  expect(',
      '    elapsed,',
      '  ).toBeLessThan(1000);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(5);
  });

  it('E38: a same-file function returning performance.now() samples taints its call', () => {
    const res = analyze([
      'async function run() {',
      '  const times = [];',
      '  for (let i = 0; i < 5; i++) {',
      '    const s = performance.now();',
      '    await step();',
      '    times.push(performance.now() - s);',
      '  }',
      '  return { times };',
      '}',
      'it("reads while the worker writes", async () => {',
      '  expect(Math.max(...(await run()).times)).toBeLessThan(50);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(11);
  });

  it('E38: an elapsed value set in a beforeAll of the enclosing describe taints the case that bounds it', () => {
    const res = analyze([
      'describe("scan", () => {',
      '  let elapsedMs;',
      '  beforeAll(() => {',
      '    const t0 = performance.now();',
      '    scan();',
      '    elapsedMs = performance.now() - t0;',
      '  });',
      '  it("scans fast", () => {',
      '    expect(elapsedMs).toBeLessThan(5000);',
      '  });',
      '  it("unrelated count", () => {',
      '    expect(rows.length).toBeLessThan(5000);',
      '  });',
      '});',
    ]);
    expect(res.findings.map((f) => f.line)).toEqual([9]);
  });

  it('E44: flags startLagMonitor and rssBytes helper bounds', () => {
    const res = analyze([
      'it("keeps the loop responsive", async () => {',
      '  const lag = startLagMonitor();',
      '  await work();',
      '  expect(lag.max).toBeLessThan(50);',
      '});',
      'it("stays under 2.5 GiB", async () => {',
      '  expect(await rssBytes(pid)).toBeLessThanOrEqual(2.5 * GiB);',
      '});',
    ]);
    expect(res.findings).toHaveLength(2);
    expect(res.findings.map((f) => f.line)).toEqual([4, 7]);
    expect(res.findings[0].form).toContain('startLagMonitor()');
    expect(res.findings[1].form).toContain('rssBytes()');
  });

  it('a function declaration named rssBytes is not a reading', () => {
    const res = analyze([
      'function rssBytes(pid) { return 1; }',
      'it("x", () => {',
      '  expect(limit).toBeLessThan(5);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('E43: a Map.set(…, performance.now()) taints the map and its reads', () => {
    const res = analyze([
      'it("answers quickly", () => {',
      '  const m = new Map();',
      '  m.set(k, performance.now());',
      '  expect(performance.now() - m.get(k)).toBeLessThan(100);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(4);
  });

  it('E43: a collection receiving a tainted identifier through push/set (arguments on later lines) taints it', () => {
    const res = analyze([
      'it("p95 of pushes", () => {',
      '  const t = [];',
      '  const s = performance.now();',
      '  const d = performance.now() - s;',
      '  t.push(',
      '    d,',
      '  );',
      '  expect(p95(t)).toBeLessThan(5);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(8);
  });

  it('E35-form: assert(M < X) and expect(M <= X).toBe(true) are upper bounds', () => {
    const res = analyze([
      'it("a", () => {',
      '  const t0 = Date.now();',
      '  assert(Date.now() - t0 < 100);',
      '});',
      'it("b", () => {',
      '  const t0 = Date.now();',
      '  expect(Date.now() - t0 <= 100, "slow").toBe(true);',
      '});',
    ]);
    expect(res.findings.map((f) => f.line)).toEqual([3, 7]);
  });
});

describe('classification: exclusions', () => {
  it('E39: a module-level beforeEach with vi.useFakeTimers() fakes every case of the file', () => {
    const res = analyze([
      'beforeEach(() => vi.useFakeTimers());',
      'it("glides", () => {',
      '  const t0 = performance.now();',
      '  vi.advanceTimersByTime(100);',
      '  expect(performance.now() - t0).toBeLessThan(500);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('E39: a beforeEach of an enclosing describe fakes its cases but not a sibling describe', () => {
    const res = analyze([
      'describe("faked", () => {',
      '  beforeEach(() => {',
      '    vi.useFakeTimers();',
      '  });',
      '  it("a", () => {',
      '    const t0 = Date.now();',
      '    expect(Date.now() - t0).toBeLessThan(500);',
      '  });',
      '});',
      'describe("real", () => {',
      '  it("b", () => {',
      '    const t0 = Date.now();',
      '    expect(Date.now() - t0).toBeLessThan(500);',
      '  });',
      '});',
    ]);
    expect(res.findings.map((f) => f.line)).toEqual([13]);
  });

  it('E39: a no-argument vi.useFakeTimers() inside the case fakes that case', () => {
    const res = analyze([
      'it("a", () => {',
      '  vi.useFakeTimers();',
      '  const t0 = process.hrtime.bigint();',
      '  expect(process.hrtime.bigint() - t0).toBeLessThan(5n);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('E40: a setTimeout-only fake in case A leaves case B on the real clock', () => {
    const res = analyze([
      'it("case A", () => {',
      '  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });',
      '  expect(true).toBe(true);',
      '});',
      'it("case B", () => {',
      '  const t0 = Date.now();',
      '  expect(Date.now() - t0).toBeLessThan(2000);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(7);
  });

  it('E40: a toFake list naming the clock fakes it', () => {
    const res = analyze([
      'it("a", () => {',
      '  vi.useFakeTimers({ toFake: ["Date"] });',
      '  const t0 = Date.now();',
      '  expect(Date.now() - t0).toBeLessThan(2000);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('E41: an ordering check with a bare reading on the bound side is not a bound', () => {
    const res = analyze([
      'it("stamps", () => {',
      '  expect(record.createdAt).toBeLessThanOrEqual(Date.now());',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('E42: vi.setSystemTime fakes Date only: the performance.now() bound is the one finding', () => {
    const res = analyze([
      'it("mixed", () => {',
      '  vi.setSystemTime(new Date(0));',
      '  const t0 = Date.now();',
      '  const p0 = performance.now();',
      '  expect(Date.now() - t0).toBeLessThan(10);',
      '  expect(performance.now() - p0).toBeLessThan(10);',
      '});',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0].line).toBe(6);
    expect(res.findings[0].form).toContain('performance.now()');
  });

  it('E45: a lower bound is not a finding; an upper bound written with toBeGreaterThan is', () => {
    const lower = analyze([
      'it("waits at least the delay", async () => {',
      '  const t0 = Date.now();',
      '  await wait(delayMs);',
      '  const elapsed = Date.now() - t0;',
      '  expect(elapsed).toBeGreaterThanOrEqual(delayMs);',
      '});',
    ]);
    expect(lower.findings).toHaveLength(0);
    const upper = analyze([
      'it("finishes under the limit", async () => {',
      '  const limit = 1000;',
      '  const t0 = Date.now();',
      '  await work();',
      '  const elapsed = Date.now() - t0;',
      '  expect(limit).toBeGreaterThan(elapsed);',
      '});',
    ]);
    expect(upper.findings).toHaveLength(1);
    expect(upper.findings[0].line).toBe(6);
    // G5: a free or `let` limit may hold a clock value, so the candidate is dropped
    const free = analyze([
      'it("finishes under the limit", async () => {',
      '  const t0 = Date.now();',
      '  await work();',
      '  const elapsed = Date.now() - t0;',
      '  expect(limit).toBeGreaterThan(elapsed);',
      '});',
    ]);
    expect(free.findings).toHaveLength(0);
  });

  it('E46: byte sizes and call counts are not budgets', () => {
    const res = analyze([
      'it("stores compactly", () => {',
      '  const stored = store.get();',
      '  expect(JSON.stringify(stored).length).toBeLessThan(4096);',
      '  expect(spy).toHaveBeenCalledTimes(2);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });

  it('no analysis of a *.budget.test.* file (task 2.7 governs them)', () => {
    const res = analyze(ONE_BOUND, { path: 'pkg/__tests__/x.budget.test.ts' });
    expect(res.findings).toHaveLength(0);
  });

  it('a reading inside a string or a comment is not a reading', () => {
    const res = analyze([
      'it("x", () => {',
      '  // const t0 = Date.now();',
      '  const msg = "Date.now() - t0";',
      '  expect(msg.length).toBeLessThan(10);',
      '});',
    ]);
    expect(res.findings).toHaveLength(0);
  });
});

describe('scope (E47, E48) and the --list CLI', () => {
  it('E47: only the file under a plain __tests__ directory is reported', () => {
    const body = `${ONE_BOUND.join('\n')}\n`;
    const root = makeFixtureTree({
      'a.budget.test.ts': body,
      'tests/e2e/x.spec.ts': body,
      'tests/e2e/y.test.ts': body,
      'qa/x.test.ts': body,
      'pkg/fixtures/x.test.ts': body,
      'pkg/__tests__/x.test.ts': body,
    });
    const r = cli(['--root', root, '--list']);
    expect(r.status).toBe(0);
    const hits = r.stdout.split('\n').filter((l) => l.startsWith('FINDING'));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('pkg/__tests__/x.test.ts:4');
  });

  it('E48: a path-prefix argument narrows the listing to that prefix', () => {
    const body = `${ONE_BOUND.join('\n')}\n`;
    const root = makeFixtureTree({
      'packages/server/src/__tests__/a.test.ts': body,
      'packages/kb/src/__tests__/b.test.ts': body,
    });
    const all = cli(['--root', root, '--list']).stdout.split('\n').filter((l) => l.startsWith('FINDING'));
    expect(all).toHaveLength(2);
    const r = cli(['--root', root, '--list', 'packages/server/']);
    const hits = r.stdout.split('\n').filter((l) => l.startsWith('FINDING'));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('packages/server/src/__tests__/a.test.ts');
    expect(r.stdout).not.toContain('packages/kb/');
  });
});

describe('liveness allow-list (D5, A6)', () => {
  const KEEPER = 'packages/server/src/rpc-keeper/__tests__/keeper.test.ts';
  const keeperFixture = [
    'it("P1: rotation never stalls the RPC path", async () => {',
    '  let maxLatencyMs = 0;',
    '  const t0 = performance.now();',
    '  maxLatencyMs = Math.max(maxLatencyMs, performance.now() - t0);',
    '  expect(maxLatencyMs).toBeLessThan(1050);',
    '});',
  ];

  it('seeds the four D5 entries, each with a written reason', () => {
    expect(LIVENESS_ALLOW.map((e) => e.file.split('/').pop())).toEqual([
      'cli-stop-real.test.ts',
      'cli-foreground-real.test.ts',
      'shutdown-terminates-any-strategy.test.ts',
      'keeper.test.ts',
    ]);
    for (const e of LIVENESS_ALLOW) expect(e.reason.trim().length).toBeGreaterThan(0);
  });

  it('E49: an entry exempts its one assertion and is reported as allowed with the entry', () => {
    const entry = { file: KEEPER, assertion: 'expect(maxLatencyMs).toBeLessThan(1050)', reason: 'WRITE_RPC_ATTEMPT_TIMEOUT_MS 350 x 3' };
    const res = analyze(keeperFixture, { path: KEEPER, allow: [entry] });
    expect(res.findings).toHaveLength(0);
    expect(res.allowed).toHaveLength(1);
    expect(res.allowed[0].entry).toBe(entry);
    expect(res.allowed[0].line).toBe(5);
  });

  describe('on the real tree', () => {
    let list;
    beforeAll(() => {
      list = cli(['--list']);
    });

    it('E49: --list shows the keeper occurrence as allow-listed, not as a finding', () => {
      expect(list.status).toBe(0);
      const lines = list.stdout.split('\n');
      const allowed = lines.filter((l) => l.startsWith('ALLOWED') && l.includes('rpc-keeper/__tests__/keeper.test.ts'));
      expect(allowed).toHaveLength(1);
      expect(allowed[0]).toContain('expect(maxLatencyMs).toBeLessThan(1050)');
      expect(lines.filter((l) => l.startsWith('FINDING') && l.includes('keeper.test.ts:1085'))).toHaveLength(0);
    });

    it('E50: cli-foreground-real.test.ts:80, trailing comment included, matches its entry exactly once', () => {
      const src = readFileSync(join(REPO_ROOT, 'packages/server/src/__tests__/cli-foreground-real.test.ts'), 'utf8').split('\n');
      expect(src[79]).toMatch(/toBeLessThan\(10_000 \+ 20_000\); \/\/ classify budget \+ boot slack$/);
      const lines = list.stdout.split('\n');
      const allowed = lines.filter((l) => l.startsWith('ALLOWED') && l.includes('cli-foreground-real.test.ts'));
      expect(allowed).toHaveLength(1);
      expect(allowed[0]).toContain('cli-foreground-real.test.ts:80');
      // each seed entry is allow-listed against exactly one assertion, none reported as a bad entry
      expect(lines.filter((l) => l.startsWith('ALLOWED'))).toHaveLength(LIVENESS_ALLOW.length);
      expect(lines.filter((l) => l.startsWith('FINDING') && /allow-list entry/.test(l))).toHaveLength(0);
    });

    it('4.1 verify: the cited split-line, Map.set, startLagMonitor and real-clock hits are listed; fake-clock and byte-size lines are not', () => {
      const out = list.stdout;
      for (const hit of [
        'packages/server/src/__tests__/auth-redirect-base.test.ts:562',
        'packages/server/src/__tests__/sudo-credential-load.test.ts:50',
        'packages/server/src/attachments/__tests__/display-fit-perf.test.ts:81',
        'packages/server/src/access/__tests__/ladder-perf.test.ts:45',
        'packages/server/src/__tests__/sudo-credential-wiring.test.ts:41',
      ]) {
        expect(out, hit).toContain(`FINDING  ${hit}  `);
      }
      expect(out).not.toContain('packages/client/src/lib/chat/__tests__/follow-glide.test.ts');
      expect(out).not.toContain('packages/server/src/__tests__/memory-event-store.test.ts:609');
    });
  });

  it('E50: an entry written without `;` or comment matches a line that carries both', () => {
    const path = 'packages/server/src/__tests__/cli-foreground-real.test.ts';
    const entry = { file: path, assertion: 'expect(Date.now() - t0).toBeLessThan(10_000 + 20_000)', reason: 'classify budget + boot slack' };
    const res = analyze(
      [
        'it("second foreground", () => {',
        '  const t0 = Date.now();',
        '  expect(Date.now() - t0).toBeLessThan(10_000 + 20_000); // classify budget + boot slack',
        '});',
      ],
      { path, allow: [entry] },
    );
    expect(res.findings).toHaveLength(0);
    expect(res.allowed).toHaveLength(1);
  });

  it('E51: an entry with an empty or whitespace reason is itself a finding', () => {
    const lines = [
      'it("a", () => {',
      '  const t0 = Date.now();',
      '  expect(Date.now() - t0).toBeLessThan(111);',
      '});',
      'it("b", () => {',
      '  const t0 = Date.now();',
      '  expect(Date.now() - t0).toBeLessThan(222);',
      '});',
    ];
    const allow = [
      { file: 'pkg/__tests__/x.test.ts', assertion: 'expect(Date.now() - t0).toBeLessThan(111)', reason: '' },
      { file: 'pkg/__tests__/x.test.ts', assertion: 'expect(Date.now() - t0).toBeLessThan(222)', reason: '   ' },
    ];
    const res = analyze(lines, { allow });
    const bad = res.findings.filter((f) => f.kind === 'allow-entry');
    expect(bad).toHaveLength(2);
    expect(bad.every((f) => /empty reason/.test(f.form))).toBe(true);
    expect(bad.map((f) => f.entry)).toEqual(allow);
  });

  it('E52: an entry matching no assertion in its file is stale', () => {
    const allow = [{ file: 'pkg/__tests__/x.test.ts', assertion: 'expect(gone).toBeLessThan(1)', reason: 'process event' }];
    const res = analyze(ONE_BOUND, { allow });
    const bad = res.findings.filter((f) => f.kind === 'allow-entry');
    expect(bad).toHaveLength(1);
    expect(bad[0].form).toMatch(/stale/);
    expect(budget(res)).toHaveLength(1); // nothing exempted
  });

  it('E52: an entry whose file no longer exists is stale (runner)', () => {
    const root = makeFixtureTree({ 'pkg/__tests__/other.test.ts': 'it("x", () => {});\n' });
    const allow = [{ file: 'pkg/__tests__/gone.test.ts', assertion: 'expect(a).toBeLessThan(1)', reason: 'process event' }];
    const res = runBudgetGuard({ root, allow });
    const bad = res.findings.filter((f) => f.kind === 'allow-entry');
    expect(bad).toHaveLength(1);
    expect(bad[0].file).toBe('pkg/__tests__/gone.test.ts');
    expect(bad[0].form).toMatch(/stale/);
  });

  it('E53: an entry equal to the first line of two flagged assertions is ambiguous and exempts neither', () => {
    const line = 'expect(Date.now() - t0).toBeLessThan(500)';
    const lines = [
      'it("a", () => {',
      '  const t0 = Date.now();',
      `  ${line};`,
      '});',
      'it("b", () => {',
      '  const t0 = Date.now();',
      `  ${line}; // same text`,
      '});',
    ];
    const res = analyze(lines, { allow: [{ file: 'pkg/__tests__/x.test.ts', assertion: line, reason: 'process event' }] });
    const bad = res.findings.filter((f) => f.kind === 'allow-entry');
    expect(bad).toHaveLength(1);
    expect(bad[0].form).toMatch(/ambiguous/);
    expect(budget(res).map((f) => f.line)).toEqual([3, 7]);
    expect(res.allowed).toHaveLength(0);
  });

  it('E54: an entry for a mockup-loop file exempts its assertion; the file is not checked against the server real-process list (C4)', () => {
    const path = 'packages/mockup-loop/src/__tests__/mock-site-serve.test.ts';
    const entry = {
      file: path,
      assertion: 'expect(Date.now() - t0).toBeLessThan(30_000)',
      reason: 'serve_mock_site returns once the spawned site answers; bound equals the tool start timeout',
    };
    const res = analyze(
      [
        'it("serves", async () => {',
        '  const t0 = Date.now();',
        '  const a = await t.execute("t", { dir: root, port });',
        '  expect(Date.now() - t0).toBeLessThan(30_000);',
        '});',
      ],
      { path, allow: [entry] },
    );
    expect(res.findings).toHaveLength(0);
    expect(res.allowed).toHaveLength(1);
    expect(readFileSync(SCRIPT, 'utf8')).not.toContain('real-process-files');
  });
});

describe('output contract: --warn, --list, no flag', () => {
  it('E55: --warn prints one annotation per finding and appends the summary, exit 0', () => {
    const root = makeFixtureTree({ 'pkg/__tests__/a.test.ts': `${TWO_BOUNDS.join('\n')}\n` });
    const summary = join(root, 'summary.md');
    const r = cli(['--root', root, '--warn'], cleanEnv({ GITHUB_STEP_SUMMARY: summary }));
    expect(r.status).toBe(0);
    const warnings = r.stdout.split('\n').filter((l) => l.startsWith('::warning'));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/^::warning file=pkg\/__tests__\/a\.test\.ts,line=4::budget assertion in a blocking lane: .+/);
    expect(warnings[1]).toMatch(/^::warning file=pkg\/__tests__\/a\.test\.ts,line=8::budget assertion in a blocking lane: .+/);
    const md = readFileSync(summary, 'utf8');
    expect(md).toContain('### Budget assertions in blocking lanes: 2');
    const rows = md.split('\n').filter((l) => /^\| pkg\//.test(l));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('pkg/__tests__/a.test.ts:4');
    expect(rows[0]).toContain('is fast');
    expect(rows[1]).toContain('pkg/__tests__/a.test.ts:8');
    expect(rows[1]).toContain('is also fast');
  });

  it('E56: with GITHUB_STEP_SUMMARY unset, --warn prints the annotations, writes no summary file, exit 0', () => {
    const root = makeFixtureTree({ 'pkg/__tests__/a.test.ts': `${TWO_BOUNDS.join('\n')}\n` });
    const r = cli(['--root', root, '--warn'], cleanEnv());
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n').filter((l) => l.startsWith('::warning'))).toHaveLength(2);
    expect(r.stdout).not.toContain('###');
    // the guard writes only to GITHUB_STEP_SUMMARY: nothing appeared in the fixture tree
    expect(runBudgetGuard({ root }).files).toBe(1);
  });

  it('E57: no flag exits 1 on a finding and 0 on none; --list exits 0 either way', () => {
    const dirty = makeFixtureTree({ 'pkg/__tests__/a.test.ts': `${ONE_BOUND.join('\n')}\n` });
    const clean = makeFixtureTree({ 'pkg/__tests__/a.test.ts': 'it("x", () => {});\n' });
    expect(cli(['--root', dirty]).status).toBe(1);
    expect(cli(['--root', clean]).status).toBe(0);
    expect(cli(['--root', dirty, '--list']).status).toBe(0);
    expect(cli(['--root', clean, '--list']).status).toBe(0);
  });

  it('E58: the guard is wired into no blocking command: absent from ship-it, npm scripts and the vitest config; no other test references it', () => {
    for (const rel of ['.pi/skills/ship-it/SKILL.md', 'package.json', 'vitest.config.ts']) {
      expect(readFileSync(join(REPO_ROOT, rel), 'utf8'), rel).not.toContain('check-budget-assertions');
    }
    // no other test asserts anything about the guard's findings on the tree
    const list = spawnSync('git', ['ls-files', '-z', '--', '*.test.ts', '*.test.tsx', '*.test.mts', '*.test.mjs', '*.test.js'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const referencing = list.stdout
      .split('\0')
      .filter(Boolean)
      .filter((f) => f !== SELF)
      // The ci.yml contract (E11) legitimately names the warn-only step's command; it runs nothing.
      .filter((f) => f !== 'packages/shared/src/__tests__/ci-affected-selection-contract.test.ts')
      .filter((f) => /check-budget-assertions|analyzeBudgetAssertions|runBudgetGuard/.test(readFileSync(join(REPO_ROOT, f), 'utf8')));
    expect(referencing).toEqual([]);
  });
});

describe('fault injection (X3): the guard cannot fail a job', () => {
  it('X3(a): an unreadable test file becomes a warning; other findings are still printed; exit 0', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return; // root reads chmod 000 files
    const root = makeFixtureTree({
      'pkg/__tests__/a.test.ts': `${ONE_BOUND.join('\n')}\n`,
      'pkg/__tests__/locked.test.ts': `${ONE_BOUND.join('\n')}\n`,
    });
    chmodSync(join(root, 'pkg/__tests__/locked.test.ts'), 0o000);
    const r = cli(['--root', root, '--warn']);
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n');
    expect(lines.some((l) => l.startsWith('::warning::budget guard error: ') && l.includes('locked.test.ts'))).toBe(true);
    expect(lines.some((l) => l.startsWith('::warning file=pkg/__tests__/a.test.ts,line=4::'))).toBe(true);
  });

  it('X3(b): an analyzer that throws on one file becomes a warning; other findings are still printed; exit 0', () => {
    const root = makeFixtureTree({
      'pkg/__tests__/a.test.ts': `${ONE_BOUND.join('\n')}\n`,
      'pkg/__tests__/boom.test.ts': `${ONE_BOUND.join('\n')}\n`,
    });
    const out = [];
    const throwing = (path, text, allow) => {
      if (path.endsWith('boom.test.ts')) throw new Error('analyzer exploded');
      return analyzeBudgetAssertions(path, text, allow);
    };
    const code = runCli({ argv: ['--root', root, '--warn'], env: {}, out: (l) => out.push(l), analyze: throwing });
    expect(code).toBe(0);
    expect(out.some((l) => l.startsWith('::warning::budget guard error: ') && l.includes('analyzer exploded'))).toBe(true);
    expect(out.some((l) => l.startsWith('::warning file=pkg/__tests__/a.test.ts,line=4::'))).toBe(true);
  });

  it('X3(b): the runner collects the throw in errors and keeps analysing the other files', () => {
    const root = makeFixtureTree({
      'pkg/__tests__/a.test.ts': `${ONE_BOUND.join('\n')}\n`,
      'pkg/__tests__/boom.test.ts': `${ONE_BOUND.join('\n')}\n`,
    });
    const res = runBudgetGuard({
      root,
      analyze: (path, text, allow) => {
        if (path.endsWith('boom.test.ts')) throw new Error('analyzer exploded');
        return analyzeBudgetAssertions(path, text, allow);
      },
    });
    expect(res.errors).toEqual([{ file: 'pkg/__tests__/boom.test.ts', message: 'analyzer exploded' }]);
    expect(res.findings).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Guard taint classes, G1-G5, P5 readings and the budget-exempt marker
// (migrate-budget-assertions, tasks 1.1-1.10; test-plan G-01 ... G-41)
// ---------------------------------------------------------------------------

/** One case holding `body` (lines already indented by two), after `head`. */
const kase = (body, head = []) => [...head, 'it("c", () => {', ...body, '});'];
const ofKind = (res, kind) => res.findings.filter((f) => f.kind === kind);
/** A fixture with `n` budget findings and `m` marker findings. */
function expectCounts(lines, n, m = 0, opts) {
  const res = analyze(lines, opts);
  expect({ budget: budget(res).length, marker: ofKind(res, 'marker').length }).toEqual({ budget: n, marker: m });
  return res;
}

describe('G1: an instant in an object-literal property value is not a reading (task 1.2)', () => {
  it('G-01: an instant in an event literal leaves the byte size alone; a duration property still taints', () => {
    expectCounts(kase(['  const rec = { timestamp: Date.now(), id: "a" };', '  expect(JSON.stringify(rec).length).toBeLessThan(500);']), 0);
    const pos = expectCounts(
      kase(['  const t0 = Date.now();', '  const rec = { ageMs: Date.now() - t0, id: "a" };', '  expect(rec.ageMs).toBeLessThan(500);']),
      1,
    );
    expect(pos.findings[0].line).toBe(4);
  });

  it('G-02: instant plus or minus a constant stays an instant; instant minus a variable is a duration', () => {
    expectCounts(kase(['  const rec = { expiresAt: Date.now() + 1000, n: 1 };', '  expect(Object.keys(rec).length).toBeLessThan(5);']), 0);
    expectCounts(kase(['  const rec = { at: Date.now() - 1_000 };', '  expect(Object.keys(rec).length).toBeLessThan(5);']), 0);
    expectCounts(kase(['  const t0 = Date.now();', '  const rec = { at: Date.now() - t0 };', '  expect(rec.at).toBeLessThan(5);']), 1);
  });

  it('G-03: a memory value in a property value still taints', () => {
    expectCounts(kase(['  const rec = { rss: process.memoryUsage().rss };', '  expect(rec.rss).toBeLessThan(limit);']), 1);
  });

  it.each([
    ['a declaration', ['  const rec = { t: Date.now() };', '  expect(Object.keys(rec).length).toBeLessThan(5);'], ['  const t0 = 1;', '  const rec = { ageMs: Date.now() - rec0.createdAt };', '  expect(rec.ageMs).toBeLessThan(100);']],
    ['an assignment', ['  let rec;', '  rec = { t: Date.now() };', '  expect(Object.keys(rec).length).toBeLessThan(5);'], ['  let rec;', '  rec = { ageMs: Date.now() - rec0.createdAt };', '  expect(rec.ageMs).toBeLessThan(100);']],
    ['a push() argument', ['  const list = [];', '  list.push({ at: Date.now() });', '  expect(list.length).toBeLessThan(5);'], ['  const list = [];', '  list.push({ ageMs: Date.now() - rec.createdAt });', '  expect(Math.max(...list.map((s) => s.ageMs))).toBeLessThan(100);']],
    ['a set() argument', ['  const map = new Map();', '  map.set(k, { at: Date.now() });', '  expect(map.size).toBeLessThan(5);'], ['  const map = new Map();', '  map.set(k, { ageMs: Date.now() - rec.createdAt });', '  expect(map.get(k).ageMs).toBeLessThan(100);']],
  ])('G-04: %s: instant-only literal is clean, its duration twin is reported', (_site, neg, pos) => {
    expectCounts(kase(neg), 0);
    expectCounts(kase(pos), 1);
  });

  it('G-04: a return expression: the instant literal is clean, the duration twin is reported', () => {
    expectCounts(kase(['  expect(Object.keys(mk()).length).toBeLessThan(3);'], ['function mk() {', '  return { stamp: Date.now() };', '}']), 0);
    expectCounts(kase(['  expect(mk().ageMs).toBeLessThan(3);'], ['function mk() {', '  return { ageMs: Date.now() - rec.createdAt };', '}']), 1);
  });

  it('G-05: a same-file function returning { times } or { p99Ms: h.percentile(99) / 1e6 } stays tainted', () => {
    expectCounts(
      kase(['  expect(Math.max(...(await run()).times)).toBeLessThan(50);'], [
        'async function run() {',
        '  const times = [];',
        '  times.push(performance.now() - t0);',
        '  return { times };',
        '}',
      ]),
      1,
    );
    expectCounts(
      kase(['  expect((await run()).p99Ms).toBeLessThan(50);'], [
        'async function run() {',
        '  const h = monitorEventLoopDelay({ resolution: 10 });',
        '  h.enable();',
        '  return { p99Ms: h.percentile(99) / 1e6 };',
        '}',
      ]),
      1,
    );
  });

  it('G-06: the innermost literal decides; `=> ({` is a literal, `=> {` is a block body', () => {
    expectCounts(kase(['  const o = { outer: { t: Date.now() }, d: 1 };', '  expect(Object.keys(o).length).toBeLessThan(5);']), 0);
    expectCounts(kase(['  const t0 = performance.now();', '  const o = { outer: { ms: performance.now() - t0 } };', '  expect(o.outer.ms).toBeLessThan(5);']), 1);
    expectCounts(kase(['  expect(Object.keys(mk()).length).toBeLessThan(3);'], ['const mk = () => ({ t: Date.now() });']), 0);
    expectCounts(kase(['  expect(mk()).toBeLessThan(5);'], ['const mk = () => {', '  const e = performance.now() - t0;', '  return e;', '};']), 1);
  });

  it('G-07: Date.now() minus a member chain is a duration even when the literal held only an instant', () => {
    const res = expectCounts(kase(['  const ev = { t: Date.now() };', '  expect(Date.now() - ev.t).toBeLessThan(100);']), 1);
    expect(res.findings[0].line).toBe(3);
  });
});

describe('G2: a function is tainted by its own returns (task 1.3)', () => {
  it('G-08: a deadline loop returning a byte count is clean; returning a duration is reported', () => {
    expectCounts(
      kase(['  expect(await waitForStableSize(f)).toBeLessThan(1000);'], [
        'async function waitForStableSize(f) {',
        '  const deadline = Date.now() + 1000;',
        '  let size = 0;',
        '  while (Date.now() < deadline) {',
        '    size = f();',
        '  }',
        '  return size;',
        '}',
      ]),
      0,
    );
    expectCounts(kase(['  expect(stamp("x")).toBeLessThan(10);'], ['function stamp(m) {', '  log.push(`${Date.now()} ${m}`);', '  return m.length;', '}']), 0);
    expectCounts(kase(['  expect(elapsedOf()).toBeLessThan(10);'], ['function elapsedOf() {', '  return performance.now() - t0;', '}']), 1);
  });

  it.each([
    ['(a) bare return', ['function f() {', '  const t = Date.now() - t0;', '  return;', '}'], 0],
    ['(b) reading only in a throw', ['function f(bad) {', '  if (bad) {', '    throw new Error(performance.now() - t0);', '  }', '  return 1;', '}'], 0],
    ['(b) reading only in a yield', ['function* f() {', '  yield performance.now() - t0;', '}'], 0],
    ['(c) reading only in a nested return', ['function f() {', '  const g = () => {', '    return performance.now() - t0;', '  };', '  return 5;', '}'], 0],
    ['(d) expression-bodied arrow', ['const f = () => performance.now() - t0;'], 1],
    ['(e) function expression with a local fixed point', ['const f = function () {', '  const d = performance.now() - t0;', '  return d;', '};'], 1],
    ['(f) arrow with a reading it does not return', ['const f = () => {', '  const t = Date.now();', '  return 5;', '};'], 0],
  ])('G-09: %s', (_name, head, n) => {
    expectCounts(kase(['  expect(f()).toBeLessThan(5);'], head), n);
  });

  it('G-10: the E38 loop-timing helper returning its samples stays reported', () => {
    const res = expectCounts(
      kase(['  expect(Math.max(...(await run()).times)).toBeLessThan(50);'], [
        'async function run() {',
        '  const times = [];',
        '  for (let i = 0; i < 5; i++) {',
        '    const s = performance.now();',
        '    await step();',
        '    times.push(performance.now() - s);',
        '  }',
        '  return { times };',
        '}',
      ]),
      1,
    );
    expect(res.findings[0].line).toBe(11);
  });

  it('a callback assigning a local is part of the function fixed point', () => {
    expectCounts(
      kase(['  expect(await maxGap(during)).toBeLessThan(1000);'], [
        'async function maxGap(during) {',
        '  let last = Date.now();',
        '  let max = 0;',
        '  const timer = setInterval(() => {',
        '    const now = Date.now();',
        '    max = Math.max(max, now - last);',
        '    last = now;',
        '  }, 10);',
        '  await during();',
        '  return max;',
        '}',
      ]),
      1,
    );
  });
});

describe('G3: an ordering check has neither side derived (task 1.4)', () => {
  it.each([
    ['(a) stored instant <= now', ['  expect(record.createdAt).toBeLessThanOrEqual(Date.now());']],
    ['(b) now <= deadline field', ['  expect(Date.now()).toBeLessThanOrEqual(record.expiresAt);']],
    ['(c) two instants', ['  const a = Date.now();', '  work();', '  const b = Date.now();', '  expect(a).toBeLessThan(b);']],
    ['(d) now < a bound with no reading', ['  const DEADLINE = 5000;', '  expect(Date.now()).toBeLessThan(DEADLINE);']],
  ])('G-11: ordering %s is not a finding', (_n, body) => {
    expectCounts(kase(body), 0);
  });

  it.each([
    ['(a) a duration name', ['  const t0 = performance.now();', '  const elapsed = performance.now() - t0;', '  expect(elapsed).toBeLessThan(100);']],
    ['(b) now < t0 + 1000', ['  const t0 = Date.now();', '  expect(Date.now()).toBeLessThan(t0 + 1000);']],
    ['(c) end < start + 50', ['  const start = performance.now();', '  const end = performance.now();', '  expect(end).toBeLessThan(start + 50);']],
    ['(d) one side a duration', ['  const a = Date.now();', '  const b = Date.now() - t0;', '  expect(a).toBeLessThan(b);']],
  ])('G-12: %s is reported', (_n, body) => {
    expectCounts(kase(body), 1);
  });

  it('G-13: a collection holding only an instant is not derived; a duration in it is', () => {
    const neg = ['  const w = world();', '  const NOW = Date.now();', '  w.starts.set(P, NOW);', '  expect(w.probe.mock.calls.length).toBeLessThanOrEqual(2);'];
    expectCounts(kase(neg), 0);
    const pos = ['  const t0 = Date.now();', '  const w = world();', '  w.starts.set(P, Date.now() - t0);', '  expect(w.probe.mock.calls.length).toBeLessThanOrEqual(2);'];
    expectCounts(kase(pos), 1);
  });

  it('G-14: a destructured for-of binding over instants is still an ordering check', () => {
    expectCounts(
      kase([
        '  const starts = new Map();',
        '  starts.set("k", Date.now());',
        '  for (const [k, t] of starts.entries()) expect(t).toBeLessThan(Date.now());',
      ]),
      0,
    );
  });
});

describe('G4: Math.abs of two instants (task 1.5)', () => {
  it('G-15: two instants are clean; one non-reading operand or a duration pair is reported', () => {
    expectCounts(kase(['  const t1 = Date.now();', '  work();', '  const t2 = Date.now();', '  expect(Math.abs(t1 - t2)).toBeLessThan(5);']), 0);
    expectCounts(kase(['  expect(Math.abs(performance.now() - 5)).toBeLessThan(5);']), 1);
    expectCounts(
      kase([
        '  const medA = performance.now() - a0;',
        '  const medB = performance.now() - b0;',
        '  expect(Math.abs(medA - medB)).toBeLessThan(5);',
      ]),
      1,
    );
  });
});

describe('G5: toBeGreaterThan reads the expect argument as the bound only when it is a constant (task 1.6)', () => {
  const assertion = '  expect(LIMIT).toBeGreaterThan(performance.now() - t0);';
  const withT0 = (extra = []) => [...extra, '  const t0 = performance.now();'];
  it.each([
    ['(a) const literal', kase([...withT0(['  const LIMIT = 2000;']), assertion])],
    ['(b) const literal sum', kase([...withT0(['  const LIMIT = 10_000 + 20_000;']), assertion])],
    ['(c) const with parentheses, hex and `as const`', kase([...withT0(['  const LIMIT = (1e4 + 0xFF) * 2 as const;']), assertion])],
    ['(d) named value import', kase([...withT0(), assertion], ['import { LIMIT } from "./limits";'])],
    ['(e) default value import', kase([...withT0(), assertion], ['import LIMIT from "./limits";'])],
    ['(f) a literal', kase([...withT0(), '  expect(5000).toBeGreaterThan(performance.now() - t0);'])],
  ])('G-16: %s is an upper bound on the measured difference', (_n, lines) => {
    expectCounts(lines, 1);
  });

  it.each([
    ['(a) member chain', kase([...withT0(), '  expect(entry.expiresAt).toBeGreaterThan(performance.now() - t0);'])],
    ['(a) member chain, OrEqual', kase([...withT0(), '  expect(entry.expiresAt).toBeGreaterThanOrEqual(performance.now() - t0);'])],
    ['(b) a token claim against now', kase(['  expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));'])],
    ['(c) let', kase([...withT0(['  let LIMIT = 1000;']), assertion])],
    ['(d) free identifier', kase([...withT0(), assertion])],
    ['(e) a parameter', kase([...withT0(['  const check = (LIMIT) => {']), '  ' + assertion, '  };'])],
    ['(f) a call', kase([...withT0(), '  expect(getLimit()).toBeGreaterThan(performance.now() - t0);'])],
    ['(g) namespace member', kase([...withT0(), '  expect(ns.LIMIT).toBeGreaterThan(performance.now() - t0);'], ['import * as ns from "./limits";'])],
    ['(h) import type', kase([...withT0(), assertion], ['import type { LIMIT } from "./limits";'])],
    ['(i) const bound to a non-literal', kase([...withT0(['  const LIMIT = other + 1;']), assertion])],
  ])('G-17: %s is dropped (a possible clock value)', (_n, lines) => {
    expectCounts(lines, 0);
  });

  it('G-18: E45 rewritten: const limit is reported, the free or let limit is not', () => {
    const body = ['  const t0 = Date.now();', '  await work();', '  const elapsed = Date.now() - t0;', '  expect(limit).toBeGreaterThan(elapsed);'];
    const res = expectCounts(kase(['  const limit = 1000;', ...body]), 1);
    expect(res.findings[0].line).toBe(6);
    expectCounts(kase(body), 0);
    expectCounts(kase(['  let limit = 1000;', ...body]), 0);
  });
});

describe('P5 readings (task 1.7)', () => {
  const hist = (decl) => [`  ${decl} h = monitorEventLoopDelay({ resolution: 10 });`, '  h.enable();', '  await work();'];
  it.each([
    ['const h.max', 'const', 'expect(h.max / 1e6).toBeLessThan(200);'],
    ['const h.percentile(', 'const', 'expect(h.percentile(99)).toBeLessThan(limit);'],
    ['const h.mean', 'const', 'expect(h.mean).toBeLessThan(limit);'],
    ['let h.max', 'let', 'expect(h.max / 1e6).toBeLessThan(200);'],
  ])('G-19: %s is a duration reading; a file whose only token is monitorEventLoopDelay is scanned', (_n, decl, assertion) => {
    const res = expectCounts(kase([...hist(decl), `  ${assertion}`]), 1);
    expect(res.findings[0].line).toBe(5);
  });

  it.each([
    ['h.min', [...hist('const'), '  expect(h.min).toBeLessThan(5);']],
    ['h.reset() and h.enable()', [...hist('const'), '  h.reset();', '  expect(reset).toBeLessThan(5);']],
    ['a non-histogram', ['  const h = makeHist();', '  expect(h.max).toBeLessThan(5);']],
    ['bracket form', [...hist('const'), '  expect(h["max"]).toBeLessThan(5);']],
  ])('G-20: %s is not a reading', (_n, body) => {
    expectCounts(kase(body), 0);
  });

  it('G-21: hrtime(arg), uptime and startLagMonitor are duration readings; no-arg hrtime forms are instants', () => {
    expectCounts(kase(['  const t = process.hrtime();', '  work();', '  expect(process.hrtime(t)[0]).toBeLessThan(1);']), 1);
    expectCounts(kase(['  expect(process.uptime()).toBeLessThan(5);']), 1);
    expectCounts(kase(['  const lag = startLagMonitor();', '  expect(lag.max).toBeLessThan(50);']), 1);
    expectCounts(kase(['  const a = process.hrtime();', '  const b = process.hrtime();', '  expect(a).toBeLessThan(b);']), 0);
    expectCounts(kase(['  const a = process.hrtime.bigint();', '  const b = process.hrtime.bigint();', '  expect(a).toBeLessThan(b);']), 0);
  });

  it('G-22: process.cpuUsage() is not a reading', () => {
    expectCounts(kase(['  const cpu = process.cpuUsage();', '  expect(process.cpuUsage(cpu).user).toBeLessThan(limit);']), 0);
  });

  it('G-23: withEventLoopLag( is a duration reading and admits the file past the prefilter', () => {
    expectCounts(kase(['  const { elapsedMs } = await withEventLoopLag(fn);', '  expect(elapsedMs).toBeLessThan(LIMIT);']), 1);
    expectCounts(kase(['  const r = await withEventLoopLag(fn);', '  expect(r.maxDelayMs).toBeLessThan(200);']), 1);
    expectCounts(kase(['  expect(rows.length).toBeLessThan(5);']), 0); // no reading token at all: not scanned
  });

  it.each([
    ['entries()', 'times.entries()', 'const [key, ms]'],
    ['values()', 'times.values()', 'const ms'],
    ['keys()', 'times.keys()', 'const ms'],
    ['a plain name', 'times', 'const ms'],
  ])('G-24: a for-of binding over %s carries the root taint', (_n, source, binding) => {
    const body = (src) => [
      '  const times = new Map();',
      '  const plain = new Map();',
      '  times.set(k, performance.now() - t0);',
      `  for (${binding} of ${src}) {`,
      `    expect(${binding.includes('[') ? 'ms' : 'ms'}).toBeLessThan(100);`,
      '  }',
    ];
    expectCounts(kase(body(source)), 1);
    expectCounts(kase(body(source.replace('times', 'plain'))), 0);
  });

  it('G-24: for await is treated the same', () => {
    expectCounts(
      kase(['  const times = new Map();', '  times.set(k, performance.now() - t0);', '  for await (const ms of times.values()) {', '    expect(ms).toBeLessThan(100);', '  }']),
      1,
    );
  });

  it('G-25: an indexed receiver before push() taints its leading identifier and its last .name', () => {
    expectCounts(kase(['  const times = {};', '  times[k].push(performance.now() - t0);', '  expect(Math.max(...times[k])).toBeLessThan(100);']), 1);
    expectCounts(kase(['  const d = performance.now() - t0;', '  state.samples[0].push(d);', '  expect(Math.max(...state.samples[0])).toBeLessThan(100);']), 1);
    expectCounts(kase(['  const d = performance.now() - t0;', '  bag.list.push(d);', '  expect(Math.max(...bag.list)).toBeLessThan(100);']), 1);
  });
});

describe('the // budget-exempt: <reason> marker (task 1.8)', () => {
  /** A flagged assertion over a derived, non-duration count: `body` after the setup, marker text spliced by the caller. */
  const SETUP = ['  const reg = new Map();', '  const at = Date.now() + 1_000;', '  reg.set(id, at);'];
  const FLAGGED = '  expect(reg.size).toBeLessThanOrEqual(2);';

  it('G-27: the grammar forms (a)-(e) excuse the assertion; without a marker it is reported', () => {
    expectCounts(kase([...SETUP, FLAGGED]), 1);
    const forms = {
      '(a) trailing': kase([...SETUP, `${FLAGGED} // budget-exempt: entry count — shifted instant`]),
      '(b) standalone above': kase([...SETUP, '  // budget-exempt: entry count — shifted instant', FLAGGED]),
      '(c) no space': kase([...SETUP, `${FLAGGED} //budget-exempt:x`]),
      '(d) colon in the reason': kase([...SETUP, `${FLAGGED} // budget-exempt: note: a:b`]),
      '(e) first line of a split expect(': kase([...SETUP, '  expect( // budget-exempt: entry count', '    reg.size,', '  ).toBeLessThanOrEqual(2);']),
    };
    for (const [name, lines] of Object.entries(forms)) {
      const res = analyze(lines);
      expect(res.findings, name).toEqual([]);
      expect(res.marked, name).toHaveLength(1);
    }
  });

  it.each([
    ['(a) case variant', '  // Budget-Exempt: x'],
    ['(b) block comment', '  /* budget-exempt: x */'],
    ['(c) a space in the name', '  // budget exempt: x'],
    ['(d) inside a string', "  const s = 'x // budget-exempt: y';"],
    ['(e) inside a template literal', '  const s = `x // budget-exempt: y`;'],
  ])('G-28: %s is not a marker: the assertion is reported and no marker finding appears', (_n, line) => {
    expectCounts(kase([...SETUP, line, FLAGGED]), 1, 0);
  });

  it('G-29: the guard test file itself holds marker text in strings and has no marker finding', () => {
    const res = analyzeBudgetAssertions(SELF, readFileSync(join(REPO_ROOT, SELF), 'utf8'));
    expect(ofKind(res, 'marker')).toEqual([]);
  });

  it.each([
    ['(a) a: <empty>', `${FLAGGED} // budget-exempt:`],
    ['(b) whitespace only', `${FLAGGED} // budget-exempt:    `],
  ])('G-30: an empty reason is a marker finding and excuses nothing %s', (_n, last) => {
    const lines = kase([...SETUP, last]);
    const res = expectCounts(lines, 1, 1);
    expect(ofKind(res, 'marker')[0].line).toBe(5);
    expect(res.marked).toEqual([]);
  });

  it.each([
    ['(a) on a continuation line', [...SETUP, '  expect(', '    reg.size, // budget-exempt: x', '  ).toBeLessThanOrEqual(2);']],
    ['(b) two lines above', [...SETUP, '  // budget-exempt: x', '', FLAGGED]],
    ['(c) trailing a non-flagged line above', [...SETUP, '  const n = 1; // budget-exempt: x', FLAGGED]],
    ['(d) below the statement', [...SETUP, FLAGGED, '  // budget-exempt: x']],
  ])('G-31: a misplaced marker %s attaches to nothing and the assertion is reported', (_n, body) => {
    const res = expectCounts(kase(body), 1, 1);
    expect(ofKind(res, 'marker')[0].form).toMatch(/attaches to no flagged assertion/);
  });

  it('G-32: a stale marker is a finding, also in a file whose only guard-relevant token is the marker', () => {
    const res = analyze(kase(['  const list = [];', '  // budget-exempt: stale', '  expect(list.length).toBeLessThan(5);']));
    expect(ofKind(res, 'marker')).toHaveLength(1);
    const only = analyze(['// budget-exempt: stale', 'it("x", () => {});']);
    expect(ofKind(only, 'marker')).toHaveLength(1);
    expect(only.findings[0].line).toBe(1);
  });

  it('G-33: one marker covers one statement', () => {
    const two = [...SETUP, '  // budget-exempt: first', FLAGGED, FLAGGED];
    const res = expectCounts(kase(two), 1, 0);
    expect(res.findings[0].line).toBe(7);
    expectCounts(kase([...SETUP, '  // budget-exempt: first', FLAGGED, `${FLAGGED} // budget-exempt: second`]), 0, 0);
  });

  it.each([
    ['(a) a duration name', ['  const t0 = Date.now();', '  const elapsed = Date.now() - t0;', '  expect(elapsed).toBeLessThan(limit); // budget-exempt: x']],
    ['(b) Date.now() minus a member chain', ['  expect(Date.now() - job.startedAt).toBeLessThan(5000); // budget-exempt: x']],
    ['(c) fixture (b) of D4', ['  const ev = { t: Date.now() };', '  expect(Date.now() - ev.t).toBeLessThan(100); // budget-exempt: x']],
    ['(d) minus a let', ['  let x = 1;', '  expect(Date.now() - x).toBeLessThan(5); // budget-exempt: x']],
    ['(d) minus a parameter', ['  const f = (x) => {', '    expect(Date.now() - x).toBeLessThan(5); // budget-exempt: x', '  };']],
    ['(d) minus a call result', ['  expect(Date.now() - base()).toBeLessThan(5); // budget-exempt: x']],
    ['(e) a histogram .max', ['  const h = monitorEventLoopDelay();', '  expect(h.max).toBeLessThan(5); // budget-exempt: x']],
    ['(f) minus a const bound to a non-literal', ['  const HOUR = DAY / 24;', '  expect(Date.now() - HOUR).toBeLessThan(5); // budget-exempt: x']],
    ['(g) a relative bound over duration medians', ['  const a = performance.now() - t0;', '  const b = performance.now() - t1;', '  expect(a).toBeLessThan(b * 1.25); // budget-exempt: x']],
  ])('G-34: a marker on %s is refused: the assertion is reported and the marker is a finding', (_n, body) => {
    const res = expectCounts(kase(body), 1, 1);
    expect(ofKind(res, 'marker')[0].form).toMatch(/refused/);
    expect(res.marked).toEqual([]);
  });

  it.each([
    ['process.uptime()', ['  expect(process.uptime()).toBeLessThan(5); // budget-exempt: x']],
    ['process.hrtime(t)', ['  const t = process.hrtime();', '  expect(process.hrtime(t)[0]).toBeLessThan(1); // budget-exempt: x']],
    ['startLagMonitor()', ['  const lag = startLagMonitor();', '  expect(lag.max).toBeLessThan(50); // budget-exempt: x']],
    ['withEventLoopLag().elapsedMs', ['  const { elapsedMs } = await withEventLoopLag(fn);', '  expect(elapsedMs).toBeLessThan(LIMIT); // budget-exempt: x']],
    ['h.percentile(99)', ['  const h = monitorEventLoopDelay();', '  expect(h.percentile(99)).toBeLessThan(5); // budget-exempt: x']],
    ['h.mean', ['  const h = monitorEventLoopDelay();', '  expect(h.mean).toBeLessThan(5); // budget-exempt: x']],
    ['a taint through a function return', ['  expect(lapse()).toBeLessThan(5); // budget-exempt: x']],
    ['an instant minus a duration', ['  const elapsed = performance.now() - t0;', '  expect(Date.now() - elapsed).toBeLessThan(5); // budget-exempt: x']],
  ])('G-35: a marker on a bound over %s is refused', (_n, body) => {
    const head = body[0].includes('lapse') ? ['function lapse() {', '  return performance.now() - t0;', '}'] : [];
    const res = expectCounts(kase(body, head), 1, 1);
    expect(ofKind(res, 'marker')[0].form).toMatch(/refused/);
  });

  it.each([
    ['(a) process.memoryUsage() directly', ['  expect(process.memoryUsage().rss).toBeLessThan(limit); // budget-exempt: x']],
    ['(b) memory through taint', ['  const before = process.memoryUsage().heapUsed;', '  expect(before).toBeLessThan(limit); // budget-exempt: x']],
    ['(c) getHeapStatistics()', ['  expect(getHeapStatistics().used_heap_size).toBeLessThan(limit); // budget-exempt: x']],
    ['(c) process.resourceUsage()', ['  expect(process.resourceUsage().maxRSS).toBeLessThan(limit); // budget-exempt: x']],
    ['(c) rssBytes()', ['  expect(await rssBytes(pid)).toBeLessThan(limit); // budget-exempt: x']],
    ['(d) a memory property of an object literal', ['  const rec = { rss: process.memoryUsage().rss };', '  expect(rec.rss).toBeLessThan(limit); // budget-exempt: x']],
  ])('G-36: a marker on %s is refused', (_n, body) => {
    const res = expectCounts(kase(body), 1, 1);
    expect(ofKind(res, 'marker')[0].form).toMatch(/refused/);
  });

  it.each([
    ['(a) Date.now() + 5', ['  expect(Date.now() + 5).toBeLessThan(limit);'], []],
    ['(b) Date.now() - DAY', ['  expect(Date.now() - DAY).toBeLessThan(limit);'], ['const DAY = 86_400_000;']],
    ['(c) Date.now() - 1_000', ['  expect(Date.now() - 1_000).toBeLessThan(limit);'], []],
    ['(d) NOW - DAY', ['  const NOW = Date.now();', '  expect(NOW - DAY).toBeLessThan(limit);'], ['const DAY = 86_400_000;']],
    ['(d) S + 1000', ['  const S = Date.now();', '  expect(S + 1000).toBeLessThan(limit);'], []],
    ['(e) Date.now() - a value-imported LIMIT', ['  expect(Date.now() - LIMIT).toBeLessThan(limit);'], ['import { LIMIT } from "./x";']],
    ['(f) t0 + timeoutMs', ['  const t0 = Date.now();', '  expect(t0 + timeoutMs).toBeLessThan(limit);'], []],
    ['(g) an injected clock', ['  const clock = fakeClock(Date.now() - 1_000);', '  expect(clock.sleeps[0]).toBeLessThan(cap);'], []],
  ])('G-37: %s is derived but neither duration nor memory: a marker excuses it', (_n, body, head) => {
    expectCounts(kase(body, head), 1); // control: without a marker it is reported
    const marked = [...body.slice(0, -1), `${body.at(-1)} // budget-exempt: x`];
    const res = analyze(kase(marked, head));
    expect(res.findings).toEqual([]);
    expect(res.marked).toHaveLength(1);
  });

  it('G-37: a type-only import is not a constant, so the marker is refused', () => {
    expectCounts(kase(['  expect(Date.now() - LIMIT).toBeLessThan(limit); // budget-exempt: x'], ['import type { LIMIT } from "./x";']), 1, 1);
  });

  it('G-38: a marker on a toBeGreaterThan whose matcher argument is a duration is refused', () => {
    const res = expectCounts(kase(['  const LIMIT = 5000;', '  expect(LIMIT).toBeGreaterThan(performance.now() - t0); // budget-exempt: x']), 1, 1);
    expect(ofKind(res, 'marker')[0].form).toMatch(/refused/);
  });

  it('G-39: a marker on an allow-listed assertion flags nothing and is itself a finding', () => {
    const path = 'pkg/__tests__/x.test.ts';
    const assertion = 'expect(Date.now() - t0).toBeLessThan(5000)';
    const lines = kase(['  const t0 = Date.now();', `  ${assertion}; // budget-exempt: x`]);
    const res = analyze(lines, { path, allow: [{ file: path, assertion, reason: 'process event' }] });
    expect(res.allowed).toHaveLength(1);
    expect(budget(res)).toEqual([]);
    expect(ofKind(res, 'marker')).toHaveLength(1);
    expect(res.marked).toEqual([]);
  });

  it('G-26: no guard scope rule: a top-level helper at the case indent leaks its derived taint', () => {
    const lines = [
      'const S = Date.now();',
      'function restoredKeeper() {',
      '  const w = world();',
      '  w.starts.set(K, S - 1000);',
      '  return w;',
      '}',
      'describe("d", () => {',
      '  it("c", () => {',
      '    const w = restoredKeeper();',
      '    expect(w.probe.mock.calls.length).toBeLessThanOrEqual(2);',
      '  });',
      '});',
    ];
    const res = expectCounts(lines, 1);
    expect(res.findings[0].line).toBe(10);
    expectCounts(kase(['  f();', '  expect(x).toBeLessThan(5);'], ['let x;', 'function f() {', '  x = Date.now() - t0;', '}']), 1);
  });
});

describe('the marker through the CLI (G-40)', () => {
  const body = (marker) => `${kase(['  const reg = new Map();', '  reg.set(id, Date.now() + 1_000);', `  expect(reg.size).toBeLessThanOrEqual(2);${marker}`]).join('\n')}\n`;

  it('a valid marker prints MARKED, never EXEMPT, and exits 0 with and without --list', () => {
    const root = makeFixtureTree({ 'pkg/__tests__/a.test.ts': body(' // budget-exempt: entry count; shifted instant') });
    const list = cli(['--list', '--root', root]);
    expect(list.status).toBe(0);
    const marked = list.stdout.split('\n').filter((l) => l.startsWith('MARKED'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain('pkg/__tests__/a.test.ts:4');
    expect(marked[0]).toMatch(/-- budget-exempt: entry count; shifted instant$/);
    expect(list.stdout).not.toContain('EXEMPT');
    expect(cli(['--root', root]).status).toBe(0);
  });

  it('a refused marker and an empty-reason marker are findings that name the marker line and exit 1', () => {
    const refused = makeFixtureTree({
      'pkg/__tests__/a.test.ts': `${kase(['  expect(process.uptime()).toBeLessThan(5); // budget-exempt: x']).join('\n')}\n`,
    });
    const r1 = cli(['--root', refused]);
    expect(r1.status).toBe(1);
    expect(r1.stdout).toMatch(/pkg\/__tests__\/a\.test\.ts:2: budget-exempt marker refused/);
    const empty = makeFixtureTree({ 'pkg/__tests__/a.test.ts': body(' // budget-exempt:') });
    const r2 = cli(['--root', empty]);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/pkg\/__tests__\/a\.test\.ts:4: budget-exempt marker has an empty reason/);
  });
});

describe('the guard over the real files the fixes target (G-41)', () => {
  const read = (rel) => readFileSync(join(REPO_ROOT, rel), 'utf8');
  const budgetLines = (rel) => analyzeBudgetAssertions(rel, read(rel)).findings.filter((f) => f.kind === 'budget').map((f) => f.line);
  const lineOf = (rel, needle) => read(rel).split('\n').findIndex((l) => l.includes(needle)) + 1;

  it('B-srv-49/50: exactly the two admitted markers and no finding', () => {
    const rel = 'packages/server/src/__tests__/headless-pid-registry-restored-identity.test.ts';
    const res = analyzeBudgetAssertions(rel, read(rel));
    expect(res.findings).toEqual([]);
    expect(res.marked.map((m) => m.line)).toEqual([647, 649]);
    const list = cli(['--list', rel]);
    expect(list.stdout.split('\n').filter((l) => l.startsWith('MARKED'))).toHaveLength(2);
    expect(list.stdout).not.toMatch(/^FINDING/m);
  });

  it.each([
    ['packages/shared/src/__tests__/platform-process.test.ts', 'performance.timeOrigin)).toBeLessThan(5000)'],
    ['packages/server/src/__tests__/preview-pool-soak.test.ts', 'expect(Math.max(...crowded.attempts)).toBeLessThanOrEqual(100)'],
    ['packages/google-plugin/src/bridge/__tests__/google-http.test.ts', 'expect(h.sleeps[0]).toBeLessThanOrEqual(8500)'],
    ['packages/google-plugin/src/bridge/__tests__/google-http.test.ts', 'expect(h.sleeps[0]).toBeLessThanOrEqual(5500)'],
    ['packages/server/src/__tests__/memory-event-store.test.ts', 'expect(JSON.stringify(broadcastPayload).length).toBeLessThanOrEqual(2_500)'],
    ['packages/server/src/rpc-keeper/__tests__/keeper.test.ts', 'expect(size).toBeLessThan(2 * 65_536)'],
  ])('%s: the cleared assertion %s is not a finding', (rel, needle) => {
    const line = lineOf(rel, needle);
    expect(line, `${needle} still in ${rel}`).toBeGreaterThan(0);
    expect(budgetLines(rel)).not.toContain(line);
  });

  it('B-shared-17 and B-srv-95: the two edited files carry no budget finding', () => {
    expect(budgetLines('packages/shared/src/__tests__/platform-process.test.ts')).toEqual([]);
    expect(budgetLines('packages/server/src/__tests__/preview-pool-soak.test.ts')).toEqual([]);
  });
});

describe('real tree', () => {
  it('E27: real-binary.test.ts has no budget bound left on the PR legs (0 hits)', () => {
    const r = cli(['--list', 'packages/blender/src/__tests__/real-binary.test.ts']);
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n').filter((l) => l.startsWith('FINDING'))).toEqual([]);
    expect(r.stdout).toMatch(/\b0 finding\(s\)/);
  });

  it('runs on the real tree in reasonable time and never crashes (--warn exits 0)', () => {
    // bounded by the case timeout (a runner limit), not by a measured budget
    const r = cli(['--warn']);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('budget guard error');
  }, 90_000);
});
