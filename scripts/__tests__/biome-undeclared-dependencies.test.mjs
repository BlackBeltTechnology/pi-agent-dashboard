/**
 * Guardrails for the `noUndeclaredDependencies` configuration in `biome.json`.
 *
 * Two facts drive the shape of these tests:
 *
 *   1. Verifying that an override reduces a rule's finding count to zero proves
 *      coverage but CANNOT detect an over-broad glob — a wrongly-matched source
 *      file also reports zero. So the override is asserted from both sides: it
 *      must cover the known build entry points AND match nothing under `src/`.
 *
 *   2. Biome's `--only=<rule>` flag force-enables the named rule and bypasses
 *      `overrides` severity entirely. A rule resolved by override can therefore
 *      never reach zero under `--only`. The oracle is a plain `biome lint .`
 *      filtered to the rule's category, with the rule enabled in the base
 *      config. The `--only` asymmetry is pinned below so a future reader does
 *      not "simplify" the oracle back into a broken one.
 *
 * Also hosts test-plan E11 (strip-only-native-ts-loader): a value `import` of a
 * symbol used only as a type is a Biome ERROR (`lint/style/useImportType`),
 * because Node's strip-only loader leaves it as a link-time SyntaxError.
 *
 * See change: cleanup-undeclared-dependencies
 * (test-plan E15, E16, E17, E18, X4); strip-only-native-ts-loader (E11).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
const RULE = 'lint/correctness/noUndeclaredDependencies';

/**
 * Where the probe files go. Knip ignores every `generated` folder and Biome does not, so a parallel
 * `knip-scan.test.mjs` run cannot report a probe as an unused file. Holds nothing else.
 */
const PROBE_DIR = join(REPO_ROOT, 'packages', 'demo-plugin', 'src', 'generated');

/**
 * E15 is a `ci`-level scenario per the test plan. A repo-root Biome run over
 * ~2800 files, executed in parallel with every other project, starves unrelated
 * 5s-timeout tests. `npm run test:ci-scenarios` runs it alone.
 *
 * It is additionally enforced in CI by the existing `biome lint .` gate:
 * `noUndeclaredDependencies` is now `error` in the base config, so any finding
 * fails that step independently of this test.
 */
const CI_SCENARIOS = process.env.RUN_CI_SCENARIOS === '1';

const biome = JSON.parse(readFileSync(join(REPO_ROOT, 'biome.json'), 'utf8'));

/** The override block that turns the rule off for build/config entry points. */
const buildConfigOverride = biome.overrides.find(
  (o) =>
    o.linter?.rules?.correctness?.noUndeclaredDependencies === 'off' &&
    o.includes.some((g) => g.includes('vitest.config') || g.includes('forge.config')),
);

/** The override block covering test files. */
const testOverride = biome.overrides.find(
  (o) => o.includes.includes('**/__tests__/**') && o.linter?.rules?.correctness?.noUndeclaredDependencies === 'off',
);

/** The override block covering never-published trees. */
const nonPublishedOverride = biome.overrides.find(
  (o) =>
    o.includes.includes('tests/e2e/**') && o.linter?.rules?.correctness?.noUndeclaredDependencies === 'off',
);

/** Run biome and return only this rule's diagnostics. */
function lintDiagnostics(args) {
  let stdout = '';
  try {
    stdout = execFileSync('npx', ['biome', ...args, '--reporter=json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (err) {
    stdout = err.stdout ?? ''; // biome exits non-zero when it reports findings
  }
  const start = stdout.indexOf('{');
  if (start === -1) throw new Error('no JSON payload from biome');
  return JSON.parse(stdout.slice(start)).diagnostics.filter((d) => d.category === RULE);
}

/* ------------------------------------------------------------------ *
 * The oracle
 * ------------------------------------------------------------------ */

describe.runIf(CI_SCENARIOS)('repo-root findings reach zero (E15)', () => {
  it('reports no undeclared-dependency diagnostics across the repository', () => {
    expect(lintDiagnostics(['lint', '.', '--max-diagnostics=20000'])).toEqual([]);
  }, 180_000);
});

describe('the oracle actually runs the rule (X4)', () => {
  it('enables the rule at error severity in the base config', () => {
    // If the rule were absent from the base config, a plain `biome lint .` would
    // report zero because it ran nothing — a vacuous pass.
    expect(biome.linter.rules.correctness.noUndeclaredDependencies).toBe('error');
  });

  it('rejects an unknown rule name, so a typo cannot masquerade as a clean run', () => {
    expect(() =>
      execFileSync('npx', ['biome', 'lint', '--only=correctness/noSuchRule', '.'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        stdio: 'ignore',
      }),
    ).toThrow();
  }, 120_000);

  it('positive control: a genuinely undeclared import IS reported', () => {
    // The strongest anti-vacuity guard — prove the configured rule can still fail.
    // The probe lives in a PRIVATE workspace on purpose. `packages/shared` is
    // published, so a probe there enters `npm pack`'s file set and the parallel
    // publish-correctness budget test (dependency-declarations.test.mjs) fails
    // with `undeclared-import ... definitely-not-a-real-package-xyz` whenever the
    // two runs overlap. `packages/demo-plugin` is never packed and never checked,
    // and the rule is equally on there, so the anti-vacuity proof is unchanged.
    const probe = join(PROBE_DIR, '__oracle_probe__.ts');
    try {
      mkdirSync(PROBE_DIR, { recursive: true });
      writeFileSync(probe, 'import "definitely-not-a-real-package-xyz";\nexport const a = 1;\n');
      const found = lintDiagnostics(['lint', 'packages/demo-plugin/src/generated/__oracle_probe__.ts']);
      expect(found.length).toBeGreaterThan(0);
      expect(found[0].message).toContain('definitely-not-a-real-package-xyz');
    } finally {
      rmSync(probe, { force: true });
    }
  }, 120_000);

  it('pins the --only asymmetry that makes it an invalid oracle here', () => {
    // A build/config file the override silences must still report under --only.
    const target = 'packages/goal-plugin/vitest.config.ts'; // any plugin's config (flows-plugin is externalized; see change: externalize-flows-and-subagents task 5.4)
    const withOnly = lintDiagnostics(['lint', `--only=correctness/${'noUndeclaredDependencies'}`, target]);
    const plain = lintDiagnostics(['lint', target]);

    expect(withOnly.length).toBeGreaterThan(0); // --only bypasses the override
    expect(plain).toEqual([]); // the override does apply to a normal run
  }, 120_000);
});

/* ------------------------------------------------------------------ *
 * Override shape
 * ------------------------------------------------------------------ */

describe('the build/config override (E16, E17)', () => {
  it('exists and disables the rule', () => {
    expect(buildConfigOverride).toBeDefined();
  });

  it('matches no file under any src/ directory (E16)', () => {
    // An over-broad glob would silence real shipped source while still reporting zero.
    const matched = globSync(buildConfigOverride.includes, {
      cwd: REPO_ROOT,
      exclude: (p) => p.includes('node_modules') || p.includes('/dist/'),
    });
    expect(matched.length).toBeGreaterThan(0); // the glob set must match something
    expect(matched.filter((p) => /(^|\/)src\//.test(p.split('\\').join('/')))).toEqual([]);
  });

  it.each([
    'packages/electron/vite.main.config.ts',
    'packages/electron/vite.preload.config.ts',
    'packages/client/scripts/vite-build.mjs',
    'packages/electron/scripts/download-git-windows.mjs',
  ])('covers the non-obvious build entry point %s (E17)', (file) => {
    // These are exactly the files a naive
    // {vitest,vite,forge}.config.ts glob set would miss.
    expect(lintDiagnostics(['lint', file])).toEqual([]);
  }, 120_000);
});

describe('specification matches configuration (E18)', () => {
  it('every override this change asserts exists in biome.json', () => {
    expect(testOverride, 'the __tests__ override must disable the rule').toBeDefined();
    expect(buildConfigOverride, 'the build/config override must exist').toBeDefined();
    expect(nonPublishedOverride, 'the never-published-trees override must exist').toBeDefined();
  });

  it('does NOT assert the packages/server/** or scripts/** overrides the old spec claimed', () => {
    // Those were a long-standing spec-vs-config divergence; the spec delta drops
    // them rather than inventing config to match stale prose.
    const globs = biome.overrides.flatMap((o) => o.includes);
    expect(globs).not.toContain('packages/server/**');
    expect(globs).not.toContain('scripts/**');
  });

  it('covers every never-published tree named by the spec', () => {
    for (const tree of [
      'examples/**',
      'openspec/changes/**/spike/**',
      '.pi/flows/**',
      'tests/e2e/**',
      'qa/scripts/**',
      '.pi/skills/**/scripts/**',
    ]) {
      expect(nonPublishedOverride.includes).toContain(tree);
    }
  });
});

/* ------------------------------------------------------------------ *
 * E11 — type-only imports must use `import type`
 * ------------------------------------------------------------------ */

// A PRIVATE, never-published workspace (same reasoning as the oracle probe above)
// and a non-dot directory: Biome ignores dot-directories, which would make the
// run a vacuous "0 files processed".
const E11_DIR = join(PROBE_DIR, '__e11_probe__');

describe('type-only import lint rule (E11)', () => {
  it('reports `import { Iface }` used only as a type as lint/style/useImportType at error severity', () => {
    mkdirSync(E11_DIR, { recursive: true });
    writeFileSync(join(E11_DIR, 'x.ts'), 'export interface Iface {\n  a: number;\n}\n');
    writeFileSync(join(E11_DIR, 'y.ts'), 'import { Iface } from "./x.js";\nexport const v: Iface = { a: 1 };\n');

    const res = spawnSync('npx', ['biome', 'lint', 'packages/demo-plugin/src/generated/__e11_probe__/y.ts', '--reporter=json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    expect(res.status, res.stderr).not.toBe(0);
    const out = res.stdout;
    const diagnostics = JSON.parse(out.slice(out.indexOf('{'))).diagnostics;
    const hit = diagnostics.find((d) => d.category === 'lint/style/useImportType');
    expect(hit, 'useImportType must report the type-only value import').toBeDefined();
    expect(hit.severity).toBe('error');
  }, 120_000);

  it('the repo config sets useImportType to error', () => {
    expect(biome.linter.rules.style.useImportType).toBe('error');
  });
});

afterEach(() => {
  rmSync(PROBE_DIR, { recursive: true, force: true });
});
