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

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PARALLEL_MAX_WORKERS } from '../../vitest.workers';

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
