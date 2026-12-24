/**
 * Guard tests for the vitest worker consolidation.
 *
 * `vitest.workers.ts` is the single source of truth for the parallel worker
 * target. These tests keep it that way: no config restates the target as a
 * literal, the deliberately serial projects stay serial without importing the
 * module, adoption adds no dependency edge, and every config still resolves to
 * the worker count it declared before the consolidation (P1 — no effective
 * change).
 *
 * See change: make-test-suite-deterministic (test-plan E15-E17, P1).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configDefaults } from 'vitest/config';
import { PARALLEL_MAX_WORKERS, resolveParallelMaxWorkers } from '../../vitest.workers';

const REPO_ROOT = join(import.meta.dirname, '..', '..');

/** The two root modules a package config may import by RELATIVE path only (E17). */
const ROOT_MODULE_RE = /vitest\.(?:workers|budget-exclude)/;

/** Specifiers of a config text that name a root module but are not relative. */
function nonRelativeRootImports(text) {
  return [...text.matchAll(/from\s+['"]([^'"]*vitest\.(?:workers|budget-exclude)[^'"]*)['"]/g)].map((m) => m[1]).filter((spec) => !spec.startsWith('.'));
}

/** A package.json text that mentions a root module (a published dependency edge). */
const packageJsonNamesRootModule = (text) => ROOT_MODULE_RE.test(text);

/** The 7 projects that run serial by design — pinned by the spec delta. */
const SERIAL_PROJECTS = [
  'deck3d',
  'electron',
  'image-fit-extension',
  'kb-extension',
  'mockup-loop',
  'nano-banana',
  'video-production',
  'video-transcription',
];

/** Every vitest.config.ts under packages/* (depth 1) plus scripts/. */
function* vitestConfigs() {
  const packagesDir = join(REPO_ROOT, 'packages');
  for (const entry of readdirSync(packagesDir)) {
    const candidate = join(packagesDir, entry, 'vitest.config.ts');
    if (existsSync(candidate) && statSync(candidate).isFile()) yield { pkg: entry, path: candidate };
  }
  const scriptsConfig = join(REPO_ROOT, 'scripts', 'vitest.config.ts');
  if (statSync(scriptsConfig).isFile()) yield { pkg: 'scripts', path: scriptsConfig };
}

const configs = [...vitestConfigs()];

function readConfig(pkg) {
  return readFileSync(configs.find((c) => c.pkg === pkg)?.path ?? join(REPO_ROOT, 'packages', pkg, 'vitest.config.ts'), 'utf8');
}

describe('worker target single source of truth (E15)', () => {
  it('no config restates the parallel target as a literal', () => {
    const offenders = [];
    for (const { pkg, path } of configs) {
      const m = readFileSync(path, 'utf8').match(/maxWorkers:\s*([^,\n}]+)/);
      if (!m) continue; // declares no worker setting at all — fine
      const value = m[1].trim().replace(/,$/, '');
      if (value !== '1' && value !== 'PARALLEL_MAX_WORKERS') {
        offenders.push(`${pkg}: ${value}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('at least the parallel count the consolidation adopted still imports the module', () => {
    const importers = configs.filter(({ path }) => readFileSync(path, 'utf8').includes('vitest.workers'));
    // 27 parallel configs at adoption time; guard against silent de-adoption
    // while allowing the count to grow as packages are added.
    expect(importers.length).toBeGreaterThanOrEqual(27);
  });
});

describe('serial projects stay serial (E16)', () => {
  it.each(SERIAL_PROJECTS)('%s declares maxWorkers: 1 and does not import the module', (pkg) => {
    const text = readConfig(pkg);
    expect(text).toMatch(/maxWorkers:\s*1\b/);
    expect(text).not.toMatch(/vitest\.workers/);
  });
});

describe('no dependency edge added (E17)', () => {
  it('every importer uses a relative specifier', () => {
    const offenders = [];
    for (const { pkg, path } of configs) {
      for (const spec of nonRelativeRootImports(readFileSync(path, 'utf8'))) offenders.push(`${pkg}: ${spec}`);
    }
    expect(offenders).toEqual([]);
  });

  it('no package.json references the worker module', () => {
    const offenders = [];
    for (const { pkg } of configs) {
      const pkgJsonPath = pkg === 'scripts' ? null : join(REPO_ROOT, 'packages', pkg, 'package.json');
      if (!pkgJsonPath) continue;
      const text = readFileSync(pkgJsonPath, 'utf8');
      if (packageJsonNamesRootModule(text)) offenders.push(pkg);
    }
    expect(offenders).toEqual([]);
  });

  it('L-7: the predicates catch BOTH root modules (a mutant widening only one name is caught)', () => {
    for (const name of ['vitest.workers', 'vitest.budget-exclude']) {
      expect(nonRelativeRootImports(`import { X } from "../../${name}";`), `relative ${name}`).toEqual([]);
      expect(nonRelativeRootImports(`import { X } from 'pi-dashboard-shared/${name}';`), `bare ${name}`).toEqual([`pi-dashboard-shared/${name}`]);
      expect(packageJsonNamesRootModule(`{ "files": ["${name}.ts"] }`), `files ${name}`).toBe(true);
      expect(packageJsonNamesRootModule(`{ "scripts": { "x": "tsx ${name}.ts" } }`), `scripts ${name}`).toBe(true);
    }
    expect(packageJsonNamesRootModule('{ "name": "p" }')).toBe(false);
  });
});

describe('root budget-exclude module (L-5, D9)', () => {
  const EIGHT = [
    'packages/blender/vitest.config.ts',
    'packages/kb-plugin/vitest.config.ts',
    'packages/server/vitest.config.ts',
    'packages/server/vitest.real-process.config.ts',
    'packages/sim-extension/vitest.config.ts',
    'packages/sim-plugin/vitest.config.ts',
    'packages/skill-atlas-plugin/vitest.config.ts',
    'scripts/vitest.config.ts',
  ];

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    ['unset', undefined, ['**/*.budget.test.*']],
    ['"1"', '1', []],
    ['"0"', '0', ['**/*.budget.test.*']],
  ])('vitest.workers re-exports vitest.budget-exclude\'s value with RUN_BUDGET_TESTS %s', async (_label, value, expected) => {
    vi.resetModules();
    if (value === undefined) vi.stubEnv('RUN_BUDGET_TESTS', undefined);
    else vi.stubEnv('RUN_BUDGET_TESTS', value);
    const exclude = await import('../../vitest.budget-exclude');
    const workers = await import('../../vitest.workers');
    expect(exclude.BUDGET_TEST_EXCLUDE).toEqual(expected);
    expect(workers.BUDGET_TEST_EXCLUDE).toEqual(exclude.BUDGET_TEST_EXCLUDE);
  });

  it('vitest.budget-exclude.ts imports nothing (no cycle through vitest.workers.ts)', () => {
    const text = readFileSync(join(REPO_ROOT, 'vitest.budget-exclude.ts'), 'utf8');
    expect(text).not.toMatch(/^\s*import\s/m);
    expect(text).not.toMatch(/\brequire\s*\(/);
    expect(text).not.toMatch(/\bimport\s*\(/);
    expect(text).not.toMatch(/from\s+['"]/);
  });

  it('the eight existing spreaders still import the spread from vitest.workers, unchanged by this change', () => {
    for (const rel of EIGHT) {
      const text = readFileSync(join(REPO_ROOT, rel), 'utf8');
      expect(text, rel).toMatch(/from\s+['"][^'"]*vitest\.workers['"]/);
      expect(text, rel).not.toContain('vitest.budget-exclude');
      expect(text, rel).toContain('...BUDGET_TEST_EXCLUDE');
    }
  });
});

describe('effective worker count unchanged (P1)', () => {
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: pre-existing census; this change only added deck3d to the serial list.
  it('every importing config resolves to the shared target; serial configs to 1', async () => {
    const wrong = [];
    for (const { pkg, path } of configs) {
      const mod = await import(`${path}?worker-census-${pkg}`);
      const config = typeof mod.default === 'function' ? await mod.default({}) : mod.default;
      const resolved = config?.test?.maxWorkers;
      // A config that IMPORTS the module must actually resolve to it (an
      // import whose resolution silently fails would pass a looser check);
      // serial projects must resolve to exactly 1; anything else (only
      // dashboard-plugin-skill today) declares no worker setting at all.
      const importsModule = readFileSync(path, 'utf8').includes('vitest.workers');
      const expected = importsModule
        ? PARALLEL_MAX_WORKERS
        : SERIAL_PROJECTS.includes(pkg)
          ? 1
          : undefined;
      if (resolved !== expected) {
        wrong.push(`${pkg}: resolved ${String(resolved)}, expected ${String(expected)}`);
      }
    }
    expect(wrong).toEqual([]);
    // The shared target must actually be in effect somewhere — a consolidation
    // that resolved everything to undefined would wrongly pass the check above.
    const resolvedValues = [];
    for (const { pkg, path } of configs) {
      const mod = await import(`${path}?worker-census-${pkg}`);
      const config = typeof mod.default === 'function' ? await mod.default({}) : mod.default;
      resolvedValues.push(config?.test?.maxWorkers);
    }
    expect(resolvedValues).toContain(PARALLEL_MAX_WORKERS);
  });
});

describe('budget lane switch (E1, change: stabilize-blocking-test-lanes D1)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** Re-import the module under one `RUN_BUDGET_TESTS` value (`undefined` = unset). */
  async function budgetExcludeFor(value) {
    vi.resetModules();
    if (value === undefined) vi.stubEnv('RUN_BUDGET_TESTS', undefined);
    else vi.stubEnv('RUN_BUDGET_TESTS', value);
    return (await import('../../vitest.workers')).BUDGET_TEST_EXCLUDE;
  }

  it.each([undefined, '0', 'true', ' 1'])('RUN_BUDGET_TESTS=%j keeps the budget glob excluded', async (value) => {
    expect(await budgetExcludeFor(value)).toEqual(['**/*.budget.test.*']);
  });

  it('RUN_BUDGET_TESTS="1" (exactly) empties the exclusion', async () => {
    expect(await budgetExcludeFor('1')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Lane plumbing: every config that collects a budget file spreads the exclusion (L-1..L-3, L-6,
// L-8, L-14, L-28). See change: migrate-budget-assertions (design D9, O7).
// ---------------------------------------------------------------------------------------------

const BUDGET_GLOB = '**/*.budget.test.*';

/** The 20 parallel package configs that gain the spread (task 2.1). */
const PARALLEL_SPREADERS = [
  'shared', 'extension', 'kb', 'agent-teams-plugin', 'apple-tools', 'automation-plugin', 'blackhole-plugin',
  'chat-gateway', 'craft-web-plugin', 'dashboard-plugin-runtime', 'gmail-plugin', 'google-plugin',
  'mcp-client-plugin', 'mcp-server-plugin', 'memory-eval', 'path-containment-guard', 'roles-plugin',
  'subagents-plugin', 'system-one', 'untrusted-content-guard',
];
/** The 5 serial configs: spread from `vitest.budget-exclude.ts` only (task 2.2). */
const SERIAL_SPREADERS = ['deck3d', 'kb-extension', 'mockup-loop', 'electron', 'video-transcription'];
/** 20 parallel + 5 serial + client jsdom + client node = 27 (task 2.3). */
const LANE_CONFIGS = [
  ...PARALLEL_SPREADERS.map((p) => ({ label: p, rel: `packages/${p}/vitest.config.ts` })),
  ...SERIAL_SPREADERS.map((p) => ({ label: p, rel: `packages/${p}/vitest.config.ts` })),
  { label: 'client (jsdom)', rel: 'packages/client/vitest.config.ts' },
  { label: 'client (node)', rel: 'packages/client/vitest.node.config.ts' },
];

let importSeq = 0;
/** Resolve a config module fresh under one `RUN_BUDGET_TESTS` value (`undefined` = unset). */
async function resolveConfig(rel, laneValue) {
  vi.resetModules();
  if (laneValue === undefined) vi.stubEnv('RUN_BUDGET_TESTS', undefined);
  else vi.stubEnv('RUN_BUDGET_TESTS', laneValue);
  const mod = await import(`${join(REPO_ROOT, rel)}?lane-${importSeq++}`);
  return typeof mod.default === 'function' ? await mod.default({}) : mod.default;
}

describe('every collecting config spreads the budget exclusion (L-1, L-2, L-3)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('the lane list is the 27 configs of the inventory', () => {
    expect(LANE_CONFIGS).toHaveLength(27);
  });

  it.each(LANE_CONFIGS)('L-1: $label excludes the budget glob AND keeps every vitest default exclusion', async ({ rel }) => {
    const exclude = (await resolveConfig(rel, undefined)).test?.exclude ?? [];
    expect(exclude, `${rel} drops the budget glob`).toContain(BUDGET_GLOB);
    for (const entry of configDefaults.exclude) expect(exclude, `${rel} lost default ${entry}`).toContain(entry);
  });

  it.each(LANE_CONFIGS)('L-2: $label lifts the exclusion only for RUN_BUDGET_TESTS exactly "1"', async ({ rel }) => {
    for (const value of ['0', 'true', '', ' 1', '01']) {
      const exclude = (await resolveConfig(rel, value)).test?.exclude ?? [];
      expect(exclude, `${rel} with RUN_BUDGET_TESTS=${JSON.stringify(value)}`).toContain(BUDGET_GLOB);
    }
    const lifted = (await resolveConfig(rel, '1')).test?.exclude ?? [];
    expect(lifted, `${rel} ignores RUN_BUDGET_TESTS=1 (literal glob?)`).not.toContain(BUDGET_GLOB);
    for (const entry of configDefaults.exclude) expect(lifted, `${rel} lost default ${entry} under "1"`).toContain(entry);
  });

  it('L-3: every package that holds a tracked budget file has its collecting config(s) excluding the glob', async () => {
    const tracked = execFileSync('git', ['ls-files', '*.budget.test.*'], { cwd: REPO_ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && !f.endsWith('.AGENTS.md') && !f.includes('__snapshots__') && existsSync(join(REPO_ROOT, f)));
    const configsFor = (file) => {
      const pkg = /^packages\/([^/]+)\//.exec(file)?.[1];
      if (pkg === 'client') return ['packages/client/vitest.config.ts', 'packages/client/vitest.node.config.ts'];
      if (pkg === 'server') return ['packages/server/vitest.config.ts', 'packages/server/vitest.real-process.config.ts'];
      if (pkg) return [`packages/${pkg}/vitest.config.ts`];
      if (file.startsWith('scripts/')) return ['scripts/vitest.config.ts'];
      return [];
    };
    expect(tracked.length).toBeGreaterThan(0);
    const missing = [];
    for (const file of tracked) {
      const rels = configsFor(file);
      if (rels.length === 0) missing.push(`${file}: no known collecting config`);
      for (const rel of rels) {
        const exclude = (await resolveConfig(rel, undefined)).test?.exclude ?? [];
        if (!exclude.includes(BUDGET_GLOB)) missing.push(`${file}: ${rel} does not exclude ${BUDGET_GLOB}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('serial configs keep the E16 shape with the spread (L-6)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** E16 predicate (whole-text) and the P1 census expectation, applied to a config text. */
  const passesE16 = (text) => /maxWorkers:\s*1\b/.test(text) && !/vitest\.workers/.test(text);
  const censusExpects = (text) => (/vitest\.workers/.test(text) ? PARALLEL_MAX_WORKERS : 1);
  const BODY = 'export default defineConfig({ test: { exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE], maxWorkers: 1 } });\n';
  const variant = (importFrom, comment = '') => `import { configDefaults, defineConfig } from "vitest/config";\nimport { BUDGET_TEST_EXCLUDE } from "${importFrom}";\n${comment}${BODY}`;

  it('(a) the root budget-exclude import passes E16; (b) the workers import and (c) a comment naming it fail', () => {
    expect(passesE16(variant('../../vitest.budget-exclude'))).toBe(true);
    expect(passesE16(variant('../../vitest.workers'))).toBe(false);
    expect(passesE16(variant('../../vitest.budget-exclude', '// not vitest.workers, only the budget list\n'))).toBe(false);
    // The census would expect the shared target from (b), which a serial config can never resolve.
    expect(censusExpects(variant('../../vitest.budget-exclude'))).toBe(1);
    expect(censusExpects(variant('../../vitest.workers'))).toBe(PARALLEL_MAX_WORKERS);
  });

  it.each(SERIAL_SPREADERS)('%s passes E16, imports the root module and still resolves maxWorkers 1 after the spread', async (pkg) => {
    const text = readConfig(pkg);
    expect(passesE16(text)).toBe(true);
    expect(text).toMatch(/from\s+['"]\.\.\/\.\.\/vitest\.budget-exclude['"]/);
    const config = await resolveConfig(`packages/${pkg}/vitest.config.ts`, undefined);
    expect(config.test.maxWorkers).toBe(1);
    expect(config.test.exclude).toContain(BUDGET_GLOB);
  });
});

describe('electron-budget root project (L-8)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const BUDGET_CFG = 'packages/electron/vitest.budget.config.ts';
  const CONTRACT_CFG = 'packages/electron/vitest.build-contract.config.ts';

  it('has the pinned shape, matches the build-contract group and spreads the lane exclusion', async () => {
    const budget = (await resolveConfig(BUDGET_CFG, undefined)).test;
    const contract = (await resolveConfig(CONTRACT_CFG, undefined)).test;
    expect(budget.name).toBe('electron-budget');
    expect(budget.include).toEqual(['src/**/*.budget.test.ts']);
    expect(budget.environment).toBe('node');
    expect(budget.pool).toBe('forks');
    expect(budget.maxWorkers).toBe(PARALLEL_MAX_WORKERS);
    expect(budget.maxWorkers).toBe(contract.maxWorkers);
    expect(budget.globalSetup).toEqual(contract.globalSetup);
    expect(budget.exclude).toContain(BUDGET_GLOB);
    for (const entry of configDefaults.exclude) expect(budget.exclude).toContain(entry);
    expect('retry' in budget).toBe(false);
    const lifted = (await resolveConfig(BUDGET_CFG, '1')).test;
    expect(lifted.exclude).not.toContain(BUDGET_GLOB);
  });
});

describe('client jsdom vs node config under the lane (L-14)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('lane unset: jsdom excludes node list + budget glob + defaults; node keeps its include and excludes defaults + budget glob', async () => {
    const { NODE_ENV_TESTS } = await import('../../packages/client/vitest.node-tests.ts');
    const jsdom = (await resolveConfig('packages/client/vitest.config.ts', undefined)).test;
    const node = (await resolveConfig('packages/client/vitest.node.config.ts', undefined)).test;
    expect(jsdom.exclude).toEqual([...configDefaults.exclude, ...NODE_ENV_TESTS, BUDGET_GLOB]);
    expect(node.include).toEqual([...NODE_ENV_TESTS]);
    expect(node.exclude).toEqual([...configDefaults.exclude, BUDGET_GLOB]);
  });

  it('lane "1": neither client project excludes the budget glob, so node-listed budget entries are collected', async () => {
    const jsdom = (await resolveConfig('packages/client/vitest.config.ts', '1')).test;
    const node = (await resolveConfig('packages/client/vitest.node.config.ts', '1')).test;
    expect(jsdom.exclude).not.toContain(BUDGET_GLOB);
    expect(node.exclude).toEqual([...configDefaults.exclude]);
  });

  it('the E11 string pins stay verbatim', () => {
    expect(readConfig('client')).toContain('...NODE_ENV_TESTS');
    expect(readFileSync(join(REPO_ROOT, 'packages/client/vitest.node.config.ts'), 'utf8')).toContain('include: [...NODE_ENV_TESTS]');
  });
});

describe('package timeouts are untouched by the spread edits (L-28)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    ['packages/server/vitest.config.ts', 30_000],
    ['packages/client/vitest.config.ts', 15_000],
    ['packages/shared/vitest.config.ts', 30_000],
    ['packages/extension/vitest.config.ts', 30_000],
    ['scripts/vitest.config.ts', 30_000],
  ])('%s testTimeout is %i', async (rel, expected) => {
    expect((await resolveConfig(rel, undefined)).test.testTimeout).toBe(expected);
  });

  it('the client testing-library asyncUtilTimeout stays 10000', () => {
    expect(readFileSync(join(REPO_ROOT, 'packages/client/src/test-support/virtualizer-jsdom.ts'), 'utf8')).toMatch(/configure\(\{\s*asyncUtilTimeout:\s*10_000\s*\}\)/);
  });
});

// ---------------------------------------------------------------------------------------------
// resolveParallelMaxWorkers + pool census. See change: speed-up-vitest-suite (test-plan S1, S3).
// ---------------------------------------------------------------------------------------------

describe('resolveParallelMaxWorkers (S1)', () => {
  it.each([
    ['default', {}, '50%'],
    ['CI is the same default', { CI: 'true' }, '50%'],
    ['opt up to 75%', { PI_VITEST_MAX_WORKERS: '75%' }, '75%'],
    ['valid percent override', { PI_VITEST_MAX_WORKERS: '100%' }, '100%'],
    ['valid integer override', { PI_VITEST_MAX_WORKERS: '8' }, 8],
    ['override wins over CI', { CI: 'true', PI_VITEST_MAX_WORKERS: '4' }, 4],
    ['1% lower bound', { PI_VITEST_MAX_WORKERS: '1%' }, '1%'],
  ])('%s', (_label, env, expected) => {
    expect(resolveParallelMaxWorkers(env)).toBe(expected);
  });

  it.each(['', '0', '-1', '150%', '0%', '101%', 'abc', '1.5', '8 ', '%'])('invalid override %j falls back to the default', (value) => {
    expect(resolveParallelMaxWorkers({ PI_VITEST_MAX_WORKERS: value })).toBe('50%');
  });

  it('PARALLEL_MAX_WORKERS is bound to the resolver for the current environment', () => {
    expect(PARALLEL_MAX_WORKERS).toBe(resolveParallelMaxWorkers(process.env));
  });
});

describe('no tracked vitest config hardcodes a percentage target (S1)', () => {
  // A literal "50%" next to a PI_VITEST_MAX_WORKERS-derived target makes the root runner refuse to group the projects
  // ("different 'maxWorkers' but same 'sequence.groupOrder'"), so every tracked config must import the target.
  it('no git-tracked vitest*.ts declares maxWorkers as a string literal', () => {
    const tracked = execFileSync('git', ['ls-files', '**vitest*.config.ts', 'vitest*.ts'], { cwd: REPO_ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && existsSync(join(REPO_ROOT, f)));
    const offenders = tracked.filter((f) => /maxWorkers:\s*['"]/.test(readFileSync(join(REPO_ROOT, f), 'utf8')));
    expect(tracked.length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});

describe('pool census (S3)', () => {
  const poolOf = (rel) => readFileSync(join(REPO_ROOT, rel), 'utf8').match(/pool:\s*['"](\w+)['"]/)?.[1];

  it('only the client jsdom project runs on threads; every process/HOME-mutating project stays on forks', () => {
    expect(poolOf('packages/client/vitest.config.ts')).toBe('threads');
    for (const rel of [
      'packages/server/vitest.config.ts',
      'packages/extension/vitest.config.ts',
      'packages/client/vitest.node.config.ts',
      'packages/electron/vitest.budget.config.ts',
    ]) {
      expect(poolOf(rel), rel).toBe('forks');
    }
  });

  it('every config that uses setup-home-perfile.ts stays on forks', () => {
    const offenders = [];
    for (const { pkg, path } of configs) {
      const text = readFileSync(path, 'utf8');
      if (text.includes('setup-home-perfile') && !/pool:\s*['"]forks['"]/.test(text)) offenders.push(pkg);
    }
    expect(offenders).toEqual([]);
  });

  it('the client jsdom project keeps isolate: true (never set to false)', () => {
    expect(readFileSync(join(REPO_ROOT, 'packages/client/vitest.config.ts'), 'utf8')).not.toMatch(/^\s*isolate:\s*false/m);
  });
});
