import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deferDecision,
  filesystemRealityCheck,
  leftoverTasks,
  parseManifest,
} from '../manifest.ts';
import { tmpDir, writeConfig } from './helpers/config-fixture.ts';
import { runCli } from './helpers/dist.ts';

// ── 6.1 parseManifest ────────────────────────────────────────────────
describe('parseManifest', () => {
  const wellFormed = `
## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | R1          | BVA       | L1    | automated   | 0     | call    | throws              |
| E2 | R1          | BVA       | L3    | automated   | max   | call    | 200                 |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| F2 | R2          | visual    | —     | manual-only | page  | look    | feels right         |
`;

  it('parses well-formed rows into {id, level, disposition}', () => {
    const rows = parseManifest(wellFormed);
    expect(rows).toEqual([
      { id: 'E1', level: 'L1', disposition: 'automated' },
      { id: 'E2', level: 'L3', disposition: 'automated' },
      { id: 'F2', level: '—', disposition: 'manual-only' },
    ]);
  });

  it('skips separator rows, header echoes, and non-table prose', () => {
    const rows = parseManifest(wellFormed);
    // 3 real rows only; the |---| separators and headers are not data.
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.id !== 'id')).toBe(true);
  });

  it('tolerates malformed rows (wrong disposition, missing cells) by skipping them', () => {
    const malformed = `
| id | requirement | technique | level | disposition | x |
|----|----|----|----|----|----|
| G1 | R | t | L1 | automated | ok |
| G2 | R | t | L1 | bogus-value | ok |
| G3 | R | t | L1 |  | ok |
| | R | t | L1 | automated | ok |
`;
    const rows = parseManifest(malformed);
    expect(rows).toEqual([{ id: 'G1', level: 'L1', disposition: 'automated' }]);
  });

  it('returns [] for a table with no disposition column', () => {
    const noDispo = `
| id | requirement | technique | level | input |
|----|----|----|----|----|
| E1 | R | t | L1 | 0 |
`;
    expect(parseManifest(noDispo)).toEqual([]);
  });

  it('returns [] on empty / non-table input', () => {
    expect(parseManifest('')).toEqual([]);
    expect(parseManifest('no tables here')).toEqual([]);
  });
});

// ── 6.2 deferDecision ────────────────────────────────────────────────
describe('deferDecision', () => {
  const manifest = `
| id | requirement | technique | level | disposition | input | trigger | observable |
|----|----|----|----|----|----|----|----|
| E1 | R | t | L1 | automated   | a | b | c |
| M1 | R | t | —  | manual-only | a | b | c |
| M2 | R | t | —  | manual-only | a | b | c |
`;

  it('defers when every leftover maps to a manual-only manifest row (inline tag)', () => {
    const tasks = [
      '7.1 Manual: eyeball the layout (test-plan: manual-only)',
      '7.2 Manual: check hardware LED (test-plan: manual-only)',
    ];
    const r = deferDecision(tasks, manifest);
    expect(r.action).toBe('defer');
    expect(r.deferred).toEqual(tasks);
    expect(r.blockers).toEqual([]);
  });

  it('defers when leftover references a manual-only row by manifest id', () => {
    const tasks = ['7.1 Manual: eyeball (test-plan #M1)'];
    const r = deferDecision(tasks, manifest);
    expect(r.action).toBe('defer');
  });

  it('stops when any leftover is a non-manual (automated) row', () => {
    const tasks = [
      '6.1 Unit: parser (test-plan: automated)',
      '7.1 Manual: eyeball (test-plan: manual-only)',
    ];
    const r = deferDecision(tasks, manifest);
    expect(r.action).toBe('stop');
    expect(r.blockers).toContain(tasks[0]);
    expect(r.deferred).toContain(tasks[1]);
  });

  it('stops when a leftover has no recognizable manifest disposition', () => {
    const tasks = ['3.2 Implement the widget'];
    const r = deferDecision(tasks, manifest);
    expect(r.action).toBe('stop');
    expect(r.blockers).toEqual(tasks);
  });

  it('no-manifest → falls back to legacy keyword defer', () => {
    const tasks = [
      'Manual smoke: verify the flow by hand',
      'Run the e2e acceptance pass',
    ];
    const r = deferDecision(tasks, null);
    expect(r.action).toBe('defer');
  });

  it('no-manifest → legacy keyword stop when a non-keyword task remains', () => {
    const tasks = ['Implement the parser', 'Manual: verify'];
    const r = deferDecision(tasks, null);
    expect(r.action).toBe('stop');
    expect(r.blockers).toEqual(['Implement the parser']);
  });

  it('empty leftover list → defer (nothing blocks)', () => {
    expect(deferDecision([], manifest).action).toBe('defer');
    expect(deferDecision([], null).action).toBe('defer');
  });
});

// ── 6.4 filesystemRealityCheck ───────────────────────────────────────
describe('filesystemRealityCheck', () => {
  it('an automated scenario with a missing test file is NOT satisfied', () => {
    const scenarios = [
      { id: 'E1', disposition: 'automated', testFile: 'tests/e2e/a.spec.ts' },
    ];
    const exists = () => false; // checkbox may say [x], but file is gone
    const r = filesystemRealityCheck(scenarios, exists);
    expect(r.unsatisfied).toEqual(scenarios);
    expect(r.satisfied).toEqual([]);
  });

  it('an automated scenario whose test file exists is satisfied', () => {
    const scenarios = [
      { id: 'E1', disposition: 'automated', testFile: 'a.test.ts' },
    ];
    const r = filesystemRealityCheck(scenarios, () => true);
    expect(r.satisfied).toEqual(scenarios);
    expect(r.unsatisfied).toEqual([]);
  });

  it('manual-only scenarios are never gated on a test file', () => {
    const scenarios = [
      { id: 'M1', disposition: 'manual-only', testFile: '' },
    ];
    const r = filesystemRealityCheck(scenarios, () => false);
    expect(r.unsatisfied).toEqual([]);
    expect(r.satisfied).toEqual(scenarios);
  });

  it('mixes: only the missing automated file is unsatisfied', () => {
    const scenarios = [
      { id: 'E1', disposition: 'automated', testFile: 'have.ts' },
      { id: 'E2', disposition: 'automated', testFile: 'missing.ts' },
      { id: 'M1', disposition: 'manual-only', testFile: '' },
    ];
    const exists = (p) => p === 'have.ts';
    const r = filesystemRealityCheck(scenarios, exists);
    expect(r.unsatisfied.map((s) => s.id)).toEqual(['E2']);
  });
});

// ── leftoverTasks (shared checkbox parser) ───────────────────────────
describe('leftoverTasks', () => {
  it('keeps indented open tasks, skips done ones and closed fenced blocks', () => {
    const text = ['- [ ] 1.1 a', '  - [ ] 1.2 b', '- [x] 1.3 c', '- [X] 1.4 d', '```md', '- [ ] 9.9 example', '```', '- [ ] 1.5 e'].join('\n');
    expect(leftoverTasks(text)).toEqual(['- [ ] 1.1 a', '- [ ] 1.2 b', '- [ ] 1.5 e']);
  });

  it('an unclosed fence hides nothing: real work after it is still a leftover', () => {
    expect(leftoverTasks('```\n- [ ] 1.1 a\n')).toEqual(['- [ ] 1.1 a']);
  });

  it('handles CRLF files', () => {
    expect(leftoverTasks('- [ ] 1.1 a\r\n- [x] 1.2 b\r\n')).toEqual(['- [ ] 1.1 a']);
  });
});

// ── manifest defer --write (change: guard-task-ticks) ────────────────
describe('manifest defer --write', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });
  const PLAN = `
| id | level | disposition |
|----|----|----|
| E1 | L1 | automated |
| M1 | - | manual-only |
| M2 | - | manual-only |
| M3 | - | manual-only |
`;
  function change(tasksText: string, opts: { plan?: string; config?: unknown } = {}) {
    const root = tmpDir('osp-defer-');
    dirs.push(root);
    if (opts.config !== undefined) writeConfig(root, opts.config);
    const dir = path.join(root, 'openspec', 'changes', 'x');
    fs.mkdirSync(dir, { recursive: true });
    const tasks = path.join(dir, 'tasks.md');
    fs.writeFileSync(tasks, tasksText);
    if (opts.plan) fs.writeFileSync(path.join(dir, 'test-plan.md'), opts.plan);
    const defer = (cwd = root, extra: string[] = ['--write']) =>
      runCli(['manifest', 'defer', '--tasks', tasks, '--test-plan', path.join(dir, 'test-plan.md'), ...extra], {
        cwd,
        env: { ...process.env, HOME: root },
      });
    return { root, tasks, defer, read: () => fs.readFileSync(tasks, 'utf8') };
  }

  it('#E18 all leftovers manual-only → exit 0 and exactly those boxes are ticked', () => {
    const before = [
      '# Tasks',
      '- [x] 1.1 done',
      '- [ ] 2.1 look (test-plan #M1)',
      '  - [ ] 2.2 look (test-plan #M2)',
      '- [ ] 2.3 look (test-plan #M3)',
      '',
    ].join('\n');
    const c = change(before, { plan: PLAN });
    expect(c.defer(c.root, []).status).toBe(0);
    expect(c.read(), 'without --write nothing is written').toBe(before);
    const r = c.defer();
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const a = before.split('\n');
    const b = c.read().split('\n');
    expect(b).toHaveLength(a.length);
    const changed = a.flatMap((l, i) => (l === b[i] ? [] : [i]));
    expect(changed).toEqual([2, 3, 4]);
    for (const i of changed) expect(b[i]).toBe(a[i]!.replace('[ ]', '[x]'));
  });

  it('#E19 one leftover is real work → exit 1, file unchanged', () => {
    const before = '- [ ] 2.1 (test-plan #M1)\n- [ ] 2.2 (test-plan #E1)\n- [ ] 2.3 (test-plan #M3)\n';
    const c = change(before, { plan: PLAN });
    expect(c.defer().status).toBe(1);
    expect(c.read()).toBe(before);
  });

  it('#E20 configured keywords apply, whatever the working directory', () => {
    const config = { version: 1, defer: { legacyKeywords: ['field trial'] } };
    const elsewhere = tmpDir('osp-elsewhere-');
    dirs.push(elsewhere);
    for (const from of ['project', 'elsewhere']) {
      const c = change('- [ ] 1.1 Run the field trial\n', { config });
      const r = c.defer(from === 'project' ? c.root : elsewhere);
      expect(r.status, `${from}: ${r.stderr}`).toBe(0);
      expect(c.read()).toBe('- [x] 1.1 Run the field trial\n');
    }
    // The configured list replaces the built-in one.
    const c = change('- [ ] 1.1 Manual smoke\n', { config });
    expect(c.defer().status).toBe(1);
  });

  it('no config file → the built-in keyword list', () => {
    const c = change('- [ ] 1.1 Manual smoke\n');
    expect(c.defer().status).toBe(0);
    expect(c.read()).toBe('- [x] 1.1 Manual smoke\n');
  });

  // Directory permissions do not stop root, and Windows ignores them.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a write that cannot complete → exit 2, file unchanged, nothing left behind', () => {
    const before = '- [ ] 1.1 Manual smoke\n';
    const c = change(before);
    const dir = path.dirname(c.tasks);
    fs.chmodSync(dir, 0o555); // no new file can be created next to tasks.md
    try {
      expect(c.defer().status).toBe(2);
    } finally {
      fs.chmodSync(dir, 0o755);
    }
    expect(c.read()).toBe(before);
    expect(fs.readdirSync(dir)).toEqual(['tasks.md']);
  });

  it.skipIf(process.platform === 'win32')('keeps the file mode and writes through a symlink', () => {
    const c = change('- [ ] 1.1 Manual smoke\n');
    const real = path.join(c.root, 'real-tasks.md');
    fs.renameSync(c.tasks, real);
    fs.chmodSync(real, 0o640);
    fs.symlinkSync(real, c.tasks);
    expect(c.defer().status).toBe(0);
    expect(fs.lstatSync(c.tasks).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(real, 'utf8')).toBe('- [x] 1.1 Manual smoke\n');
    expect(fs.statSync(real).mode & 0o777).toBe(0o640);
  });

  it('#X4 invalid config → exit 2, file unchanged', () => {
    const before = '- [ ] 1.1 Manual smoke\n';
    const c = change(before, { config: '{' });
    const r = c.defer();
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('openspec-pipeline.json');
    expect(c.read()).toBe(before);
  });
});
