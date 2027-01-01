/**
 * Tests for `scripts/verify-published-imports.mjs`.
 *
 * Every fixture is built in a temp directory and the checker is invoked as a
 * library against it. Fixtures are deliberately NOT committed workspaces under
 * `packages/`, because the repository-wide run would scan them and fail on them
 * by design (test-plan E14).
 *
 * A verification tool that has only ever seen passing input may be passing
 * vacuously, so the known-bad cases (E1, E3, E10, X1, X2) matter more than the
 * green ones.
 *
 * See change: cleanup-undeclared-dependencies
 * (test-plan E1–E14, X1–X3).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALLOWLIST,
  analyzeRepository,
  analyzeWorkspace,
  extractSpecifiers,
  formatSummary,
  isBuiltin,
  listWorkspaces,
  packageNameOf,
  packEntryFiles,
  packWorkspace,
  parsePackOutput,
  REPO_ROOT,
  RUNTIME_FIELDS,
  reachableWorkspaces,
  rootPackage,
  tsconfigExtendsFindings,
  validateAllowlist,
  verifyDeclaredRanges,
} from '../verify-published-imports.mjs';

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'verify-published-imports.mjs');

/* ------------------------------------------------------------------ *
 * Fixture helpers
 * ------------------------------------------------------------------ */

const tempDirs = [];

/** Build a throwaway workspace. `files` maps relative path -> contents. */
function fixture(manifest, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vpi-fixture-'));
  tempDirs.push(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', ...manifest }, null, 2));
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
  return { dir, rel: 'packages/fixture', name: manifest.name ?? 'fixture', manifest: { name: 'fixture', version: '1.0.0', ...manifest } };
}

/** Run the checker against a fixture without going near `npm pack`. */
const run = (ws, packed, opts) => analyzeWorkspace(ws, packed, opts);
const rulesOf = (findings) => findings.map((f) => f.rule).sort();

afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 * Acceptance rule
 * ------------------------------------------------------------------ */

describe('undeclared imports (E1)', () => {
  it('names the workspace, the file, and the specifier, and is an error', () => {
    const ws = fixture({}, { 'index.js': 'import lp from "left-pad";' });
    const findings = run(ws, ['index.js']);

    expect(rulesOf(findings)).toEqual(['undeclared-import']);
    const [f] = findings;
    expect(f.severity).toBe('error');
    expect(f.workspace).toBe('packages/fixture');
    expect(f.file).toContain('index.js');
    expect(f.specifier).toBe('left-pad');
    expect(f.message).toContain('left-pad');
  });
});

describe('declared runtime dependencies (E2, E5)', () => {
  it.each(RUNTIME_FIELDS)('a specifier declared in %s is satisfied', (field) => {
    const ws = fixture({ [field]: { fastify: '^5.0.0' } }, { 'index.js': 'import "fastify";' });
    expect(run(ws, ['index.js'])).toEqual([]);
  });

  it('accepts an optional peer, the shape used for host-provided packages (E5)', () => {
    const ws = fixture(
      {
        peerDependencies: { '@earendil-works/pi-ai': '^0.75.5' },
        peerDependenciesMeta: { '@earendil-works/pi-ai': { optional: true } },
      },
      { 'index.js': 'const m = await import("@earendil-works/pi-ai");' },
    );
    expect(run(ws, ['index.js'])).toEqual([]);
  });
});

describe('devDependencies do not satisfy a shipped import (E3, E4)', () => {
  it('a shipped file importing a dev-only package fails, and says why (E3)', () => {
    const ws = fixture({ devDependencies: { vitest: '^4.0.0' } }, { 'index.js': 'import { vi } from "vitest";' });
    const findings = run(ws, ['index.js']);

    expect(rulesOf(findings)).toEqual(['dev-only-import']);
    expect(findings[0].severity).toBe('error');
    // The message must explain the consumer consequence, not just the rule name.
    expect(findings[0].message).toMatch(/devDependencies/);
    expect(findings[0].message).toMatch(/consumer/);
  });

  it('the same import is fine when the importing file is NOT packed (E4)', () => {
    // Mirrors packages/client: ships `dist/`, uses vitest from `src/test-support/**`.
    const ws = fixture(
      { devDependencies: { vitest: '^4.0.0' } },
      { 'dist/index.js': 'export const a = 1;', 'src/test-support/h.ts': 'import { vi } from "vitest";' },
    );
    expect(run(ws, ['dist/index.js'])).toEqual([]);
  });

  it('a package in BOTH dev and runtime fields is satisfied, not reported dev-only', () => {
    const ws = fixture(
      { devDependencies: { vite: '^6.0.0' }, peerDependencies: { vite: '^6.0.0' } },
      { 'index.js': 'import "vite";' },
    );
    expect(run(ws, ['index.js'])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * Specifier normalisation
 * ------------------------------------------------------------------ */

describe('specifier normalisation (E6, E7, E8, E9)', () => {
  it.each([
    ['fastify', 'fastify'],
    ['dagre-d3-es/src/dagre/index.js', 'dagre-d3-es'],
    ['@mdi/react', '@mdi/react'],
    ['@scope/pkg/sub/path.js', '@scope/pkg'],
    ['@mdi/js/mdiAccount', '@mdi/js'],
  ])('%s resolves to package %s', (spec, expected) => {
    expect(packageNameOf(spec)).toBe(expected);
  });

  it.each([['./foo.js'], ['../bar'], ['.'], ['..']])('%s is relative, not a package name', (spec) => {
    expect(packageNameOf(spec)).toBeNull();
  });

  it('a deep subpath is satisfied by the package declaration alone (E6)', () => {
    const ws = fixture(
      { dependencies: { 'dagre-d3-es': '^7.0.14' } },
      { 'index.js': 'import g from "dagre-d3-es/src/dagre/index.js";' },
    );
    const findings = run(ws, ['index.js']);
    expect(findings).toEqual([]);
    // Guard the specific regression: never demand a declaration named for the subpath.
    expect(findings.map((f) => f.specifier)).not.toContain('dagre-d3-es/src/dagre/index.js');
  });

  it('a scoped deep subpath resolves to two segments (E8)', () => {
    const ws = fixture({ dependencies: { '@scope/pkg': '^1.0.0' } }, { 'index.js': 'import "@scope/pkg/sub/path.js";' });
    expect(run(ws, ['index.js'])).toEqual([]);
  });

  it.each(['node:path', 'path', 'node:fs', 'fs/promises', 'node:crypto'])(
    'builtin %s is never reported (E9)',
    (spec) => {
      const ws = fixture({}, { 'index.js': `import "${spec}";` });
      expect(run(ws, ['index.js'])).toEqual([]);
    },
  );

  it('recognises builtins with and without the node: prefix', () => {
    expect(isBuiltin('path')).toBe(true);
    expect(isBuiltin('node:path')).toBe(true);
    expect(isBuiltin('left-pad')).toBe(false);
  });

  it.each(['node:sqlite', 'node:test', 'node:some-future-builtin'])(
    'treats %s as builtin regardless of the running Node version',
    (spec) => {
      // `node:` is a reserved scheme — npm cannot host a package under it, so a
      // prefixed specifier is a builtin reference by definition. Consulting the
      // interpreter's `builtinModules` instead made the verdict Node-dependent:
      // `node:sqlite` resolves on Node 24 but not Node 22, so the same tree
      // passed locally and failed CI.
      expect(isBuiltin(spec)).toBe(true);
      const ws = fixture({}, { 'index.js': `import ${JSON.stringify(spec)};` });
      expect(run(ws, ['index.js'])).toEqual([]);
    },
  );
});

/* ------------------------------------------------------------------ *
 * Relative imports
 * ------------------------------------------------------------------ */

describe('relative specifiers (E10)', () => {
  // See change: add-dictation-plugin.
  it('a Vite asset query resolves to the file it names, and still fails when that file is missing', () => {
    const source = 'import a from "./a.wasm?url";\nimport w from "./w.ts?worker&url";';
    const ws = fixture({}, { 'index.js': source, 'a.wasm': '', 'w.ts': '' });
    expect(run(ws, ['index.js', 'a.wasm', 'w.ts'])).toEqual([]);
    expect(rulesOf(run(ws, ['index.js', 'a.wasm']))).toEqual(['dangling-relative-import']);
  });

  it('a dangling relative import fails and is named', () => {
    const ws = fixture({}, { 'index.js': 'import "./missing.js";' });
    const findings = run(ws, ['index.js']);

    expect(rulesOf(findings)).toEqual(['dangling-relative-import']);
    expect(findings[0].specifier).toBe('./missing.js');
    expect(findings[0].severity).toBe('error');
  });

  it('a relative import present in the packed set passes', () => {
    const ws = fixture({}, { 'index.js': 'import "./helper.js";', 'helper.js': 'export const a = 1;' });
    expect(run(ws, ['index.js', 'helper.js'])).toEqual([]);
  });

  it('accepts the TS-ESM form: source ships as .ts but imports ./x.js', () => {
    const ws = fixture({}, { 'index.ts': 'import "./helper.js";', 'helper.ts': 'export const a = 1;' });
    expect(run(ws, ['index.ts', 'helper.ts'])).toEqual([]);
  });

  it('resolves a directory import through its index file', () => {
    const ws = fixture({}, { 'index.js': 'import "./lib";', 'lib/index.js': 'export const a = 1;' });
    expect(run(ws, ['index.js', 'lib/index.js'])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * Workspace selection + allowlist
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * tsconfig `extends` — see change: fix-ship-tsconfig-base
 * (0.8.0 shipped packages/server/tsconfig.json extending an unshipped
 * ../../tsconfig.base.json; jiti crashed `pi-dashboard start`.)
 * ------------------------------------------------------------------ */

describe('tsconfig extends must resolve inside the tarball', () => {
  const tsc = (ext) => JSON.stringify({ extends: ext, compilerOptions: {} });

  it('a dangling relative extends is an error naming file and target', () => {
    const ws = fixture({}, { 'packages/server/tsconfig.json': tsc('../../tsconfig.base.json') });
    const findings = tsconfigExtendsFindings(ws, ['packages/server/tsconfig.json']);

    expect(rulesOf(findings)).toEqual(['dangling-tsconfig-extends']);
    expect(findings[0].severity).toBe('error');
    expect(findings[0].file).toBe('packages/server/tsconfig.json');
    expect(findings[0].specifier).toBe('../../tsconfig.base.json');
  });

  it('passes when the extends target is packed', () => {
    const ws = fixture({}, { 'packages/server/tsconfig.json': tsc('../../tsconfig.base.json'), 'tsconfig.base.json': '{}' });
    expect(tsconfigExtendsFindings(ws, ['packages/server/tsconfig.json', 'tsconfig.base.json'])).toEqual([]);
  });

  it('checks array-form extends per entry', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc(['./a.json', './b.json']), 'a.json': '{}' });
    const findings = tsconfigExtendsFindings(ws, ['tsconfig.json', 'a.json']);

    expect(rulesOf(findings)).toEqual(['dangling-tsconfig-extends']);
    expect(findings[0].specifier).toBe('./b.json');
  });

  it('resolves an extension-less extends via .json', () => {
    const ws = fixture({}, { 'sub/tsconfig.json': tsc('../base'), 'base.json': '{}' });
    expect(tsconfigExtendsFindings(ws, ['sub/tsconfig.json', 'base.json'])).toEqual([]);
  });

  it('does not append .json to a target that already ends in .json (TS does not)', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc('./base.json'), 'base.json.json': '{}' });
    expect(rulesOf(tsconfigExtendsFindings(ws, ['tsconfig.json', 'base.json.json']))).toEqual(['dangling-tsconfig-extends']);
  });

  it('treats a backslash-relative extends as relative, reporting the original value', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc('.\\missing.json') });
    const findings = tsconfigExtendsFindings(ws, ['tsconfig.json']);

    expect(rulesOf(findings)).toEqual(['dangling-tsconfig-extends']);
    expect(findings[0].specifier).toBe('.\\missing.json');
  });

  it('resolves a backslash-relative extends that is packed', () => {
    const ws = fixture({}, { 'sub/tsconfig.json': tsc('..\\base.json'), 'base.json': '{}' });
    expect(tsconfigExtendsFindings(ws, ['sub/tsconfig.json', 'base.json'])).toEqual([]);
  });

  it('follows the extends chain through a packed non-tsconfig base', () => {
    const ws = fixture({}, {
      'tsconfig.json': tsc('./base.json'),
      'base.json': tsc('./shared.json'),
    });
    const findings = tsconfigExtendsFindings(ws, ['tsconfig.json', 'base.json']);

    expect(rulesOf(findings)).toEqual(['dangling-tsconfig-extends']);
    expect(findings[0].file).toBe('base.json');
    expect(findings[0].specifier).toBe('./shared.json');
  });

  it('terminates on a cyclic extends chain', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc('./a.json'), 'a.json': tsc('./tsconfig.json') });
    expect(tsconfigExtendsFindings(ws, ['tsconfig.json', 'a.json'])).toEqual([]);
  });

  it('ignores a package-name extends', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc('@tsconfig/node20/tsconfig.json') });
    expect(tsconfigExtendsFindings(ws, ['tsconfig.json'])).toEqual([]);
  });

  it('parses JSONC (comments + trailing commas) and still evaluates extends', () => {
    const body = '{\n  // base config\n  "extends": "./missing.json", /* block */\n  "compilerOptions": { "strict": true, },\n}\n';
    const ws = fixture({}, { 'tsconfig.build.json': body });
    expect(rulesOf(tsconfigExtendsFindings(ws, ['tsconfig.build.json']))).toEqual(['dangling-tsconfig-extends']);
  });

  it('an unparseable shipped tsconfig is a warning, not a crash', () => {
    const ws = fixture({}, { 'tsconfig.json': '{ "extends": ' });
    const findings = tsconfigExtendsFindings(ws, ['tsconfig.json']);

    expect(rulesOf(findings)).toEqual(['unparseable-tsconfig']);
    expect(findings[0].severity).toBe('warning');
  });

  it('only tsconfig*.json files are inspected', () => {
    const ws = fixture({}, { 'other.json': tsc('./missing.json') });
    expect(tsconfigExtendsFindings(ws, ['other.json'])).toEqual([]);
  });

  it('analyzeWorkspace applies the rule to packages/* workspaces', () => {
    const ws = fixture({}, { 'tsconfig.json': tsc('../../tsconfig.base.json') });
    expect(rulesOf(run(ws, ['tsconfig.json']))).toEqual(['dangling-tsconfig-extends']);
  });
});

describe('pack payload shapes — never a vacuous empty file set', () => {
  const files = [{ path: 'a.js' }];

  it.each([
    ['array', [{ files }]],
    ['single object', { files }],
    ['object keyed by package name (npm at a workspace root)', { '@scope/root': { name: '@scope/root', files } }],
  ])('reads the %s form', (_label, payload) => {
    expect(packEntryFiles(payload)).toEqual(['a.js']);
  });

  it('selects the entry naming the requested package, not the first one', () => {
    const payload = { '@scope/ws': { name: '@scope/ws', files: [{ path: 'ws.js' }] }, '@scope/root': { name: '@scope/root', files } };
    expect(packEntryFiles(payload, '@scope/root')).toEqual(['a.js']);
    expect(packEntryFiles([{ name: '@scope/ws', files: [{ path: 'ws.js' }] }, { name: '@scope/root', files }], '@scope/root')).toEqual(['a.js']);
  });

  it('matches the requested package by its object key when the entry has no name', () => {
    expect(packEntryFiles({ '@scope/root': { files } }, '@scope/root')).toEqual(['a.js']);
    expect(packEntryFiles({ '@scope/ws': { files: [{ path: 'ws.js' }] } }, '@scope/root')).toBeNull();
  });

  it('returns null when no entry names the requested package (loud pack-failed, not a wrong-package pass)', () => {
    expect(packEntryFiles({ '@scope/ws': { name: '@scope/ws', files } }, '@scope/root')).toBeNull();
  });

  it.each([
    ['empty array', []],
    ['object without files', { '@scope/root': { name: 'x' } }],
    ['null', null],
  ])('returns null for %s, so the caller reports pack-failed', (_label, payload) => {
    expect(packEntryFiles(payload)).toBeNull();
  });
});

describe('root package discovery', () => {
  it('a non-private root is returned with rel "."', () => {
    const ws = fixture({ name: '@scope/root' });
    const root = rootPackage(ws.dir);
    expect(root?.rel).toBe('.');
    expect(root?.dir).toBe(ws.dir);
    expect(root?.name).toBe('@scope/root');
  });

  it('a private root is skipped', () => {
    const ws = fixture({ private: true });
    expect(rootPackage(ws.dir)).toBeNull();
  });

  it('analyzeRepository applies the FULL rule set to the root (E11)', async () => {
    // Replaces fix-ship-tsconfig-base's "ONLY the tsconfig rule" test: this change
    // reverses that contract, so both the dangling extends AND the undeclared
    // import must surface. See change: check-root-package-imports.
    const ws = fixture(
      { name: 'root-fixture', files: ['index.js', 'tsconfig.json'] },
      { 'index.js': 'import "left-pad";', 'tsconfig.json': JSON.stringify({ extends: './missing.json' }) },
    );
    const { workspaces, findings } = await analyzeRepository(ws.dir, { allowlist: [] });

    expect(workspaces.map((w) => w.rel)).toEqual(['.']);
    expect(rulesOf(findings)).toEqual(['dangling-tsconfig-extends', 'undeclared-import']);
  }, 60_000);

  it('a private root is not analysed at all, even with an undeclared import (E12)', async () => {
    const ws = fixture({ private: true, files: ['index.js'] }, { 'index.js': 'import "left-pad";' });
    const { workspaces, findings } = await analyzeRepository(ws.dir, { allowlist: [] });

    expect(workspaces.map((w) => w.rel)).not.toContain('.');
    expect(findings.filter((f) => f.workspace === '.')).toEqual([]);
  }, 60_000);

  it('the real repository root is published, so it is checked', () => {
    expect(rootPackage(REPO_ROOT)?.name).toBe('@blackbelt-technology/pi-agent-dashboard');
  });
});

/* ------------------------------------------------------------------ *
 * Meta-package: reachable-workspace credit for the root's copied sources
 * See change: check-root-package-imports (test-plan E1-E13, E16, X1, X2).
 * ------------------------------------------------------------------ */

/**
 * Build a throwaway ROOT meta-package. `workspaces` maps `packages/<dir>` ->
 * manifest; they are written `private: true` so `analyzeRepository` packs only
 * the root (fast, and their own findings never mix into the root's). `files`
 * maps a root-relative path -> contents; every one of them is packed.
 */
function rootFixture(rootManifest, workspaces = {}, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vpi-root-'));
  tempDirs.push(dir);
  const write = (rel, body) => {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  };
  write('package.json', JSON.stringify({ name: 'root-fixture', version: '1.0.0', files: Object.keys(files), ...rootManifest }));
  for (const [wsDir, manifest] of Object.entries(workspaces)) {
    write(`${wsDir}/package.json`, typeof manifest === 'string' ? manifest : JSON.stringify({ private: true, version: '1.0.0', ...manifest }));
  }
  for (const [rel, body] of Object.entries(files)) write(rel, body);
  return dir;
}

// Errors only: the root now also runs `verifyDeclaredRanges`, whose `unverifiable-range`
// WARNINGS for the uninstalled fixture deps are not what these scenarios assert.
const rootFindings = async (dir) =>
  (await analyzeRepository(dir, { allowlist: [] })).findings.filter((f) => f.workspace === '.' && f.severity === 'error');
const summarise = (f) => f.map((x) => `${x.rule} ${x.file.replace(/:\d+$/, '')} ${x.specifier}`);
const PACK_TIMEOUT = 60_000;

const SERVER = { name: '@f/server', dependencies: { fastify: '1' } };

describe('reachable-workspace credit for root-shipped sources', () => {
  it('credits an import declared by a directly-depended workspace (E1)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, { 'packages/server': SERVER }, {
      'packages/server/src/x.ts': 'import "fastify";',
    });
    expect(summarise(await rootFindings(dir))).toEqual([]);
  }, PACK_TIMEOUT);

  it('credits a transitively reachable workspace the root does not list (E2)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': { ...SERVER, dependencies: { fastify: '1', '@f/shared': '1' } },
      'packages/shared': { name: '@f/shared', dependencies: { 'bonjour-service': '1' } },
    }, { 'packages/shared/src/y.ts': 'import "bonjour-service";' });
    expect(summarise(await rootFindings(dir))).toEqual([]);
  }, PACK_TIMEOUT);

  it('gives an unreachable workspace no credit (E3)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': SERVER,
      'packages/other': { name: '@f/other', dependencies: { 'left-pad': '1' } },
    }, { 'packages/other/src/z.ts': 'import "left-pad";' });
    expect(summarise(await rootFindings(dir))).toEqual(['undeclared-import packages/other/src/z.ts left-pad']);
  }, PACK_TIMEOUT);

  it('a package dev-only in the owning workspace is still dev-only-import (E4)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': { ...SERVER, devDependencies: { vitest: '1' } },
    }, { 'packages/server/src/x.ts': 'import "vitest";' });
    expect(summarise(await rootFindings(dir))).toEqual(['dev-only-import packages/server/src/x.ts vitest']);
  }, PACK_TIMEOUT);

  it('a root devDependency does not shadow a workspace runtime credit (E5)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' }, devDependencies: { fastify: '1' } }, {
      'packages/server': SERVER,
    }, { 'packages/server/src/x.ts': 'import "fastify";' });
    expect(summarise(await rootFindings(dir))).toEqual([]);
  }, PACK_TIMEOUT);

  it('gives no credit to a root file outside packages/ (E6)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, { 'packages/server': SERVER }, {
      'scripts/a.cjs': 'require("fastify");',
    });
    expect(summarise(await rootFindings(dir))).toEqual(['undeclared-import scripts/a.cjs fastify']);
  }, PACK_TIMEOUT);

  it('gives no credit to bundle output without a workspace manifest (E7)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, { 'packages/server': SERVER }, {
      'packages/dist/client/assets/a.js': 'import "left-pad";',
    });
    expect(summarise(await rootFindings(dir))).toEqual(['undeclared-import packages/dist/client/assets/a.js left-pad']);
  }, PACK_TIMEOUT);

  it('terminates on a workspace dependency cycle (E8)', async () => {
    const dir = rootFixture({ dependencies: { '@f/a': '1' } }, {
      'packages/a': { name: '@f/a', dependencies: { '@f/b': '1' } },
      'packages/b': { name: '@f/b', dependencies: { '@f/a': '1', ms: '1' } },
    }, { 'packages/b/src/q.ts': 'import "ms";' });
    // The closure itself is synchronous: a cycle would hang here, inside the 5 s default.
    expect([...reachableWorkspaces(dir, { dependencies: { '@f/a': '1' } }).keys()].sort()).toEqual(['packages/a', 'packages/b']);
    expect(summarise(await rootFindings(dir))).toEqual([]);
  }, PACK_TIMEOUT);

  it('the exception is root-only: a non-root workspace gets no cross-manifest credit (E9)', () => {
    const ws = fixture({ name: '@f/w', dependencies: { '@f/v': '1' } }, { 'src/i.ts': 'import "only-in-v";' });
    expect(rulesOf(run(ws, ['src/i.ts'], { allowlist: [] }))).toEqual(['undeclared-import']);
  });

  it('attributes by exact directory, not by prefix (E10)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': SERVER,
      'packages/server-extra': { name: '@f/server-extra' },
    }, { 'packages/server-extra/src/e.ts': 'import "fastify";' });
    expect(summarise(await rootFindings(dir))).toEqual(['undeclared-import packages/server-extra/src/e.ts fastify']);
  }, PACK_TIMEOUT);

  it('reports how many root imports the credit satisfied (E13)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': { ...SERVER, dependencies: { fastify: '1', '@f/shared': '1' } },
      'packages/shared': { name: '@f/shared', dependencies: { 'bonjour-service': '1' } },
    }, {
      'packages/server/src/x.ts': 'import "fastify";',
      'packages/shared/src/y.ts': 'import "bonjour-service";',
    });
    const result = await analyzeRepository(dir, { allowlist: [] });
    expect(result.credited).toBe(2);
    expect(formatSummary(result)).toContain('2 root import(s) credited via reachable workspace');
  }, PACK_TIMEOUT);

  it('does not count an allowlisted deep import as credited', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, { 'packages/server': SERVER }, {
      'packages/server/src/x.ts': 'import "fastify/deep";',
    });
    const allowlist = [{ workspace: '.', specifier: 'fastify', reason: 'test' }];
    expect((await analyzeRepository(dir, { allowlist })).credited).toBe(0);
    // Negative control: without the allowlist the same import IS credited.
    expect((await analyzeRepository(dir, { allowlist: [] })).credited).toBe(1);
  }, PACK_TIMEOUT);

  it('an over-exclusion surfaces as a dangling relative import (X1)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, { 'packages/server': SERVER }, {
      'packages/server/src/a.ts': 'import "./__tests__/helper.js";',
    });
    expect(summarise(await rootFindings(dir))).toEqual(['dangling-relative-import packages/server/src/a.ts ./__tests__/helper.js']);
  }, PACK_TIMEOUT);

  it('a malformed workspace manifest neither throws nor breaks reachability (X2)', async () => {
    const dir = rootFixture({ dependencies: { '@f/server': '1' } }, {
      'packages/server': SERVER,
      'packages/broken': '{ not json',
    }, { 'packages/server/src/x.ts': 'import "fastify";' });
    expect(summarise(await rootFindings(dir))).toEqual([]);
  }, PACK_TIMEOUT);
});

describe('root files list (E16)', () => {
  it('every negation comes after every include (npm-packlist is order-sensitive)', () => {
    const files = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).files;
    const negations = files.flatMap((f, i) => (f.startsWith('!') ? [i] : []));
    const includes = files.flatMap((f, i) => (f.startsWith('!') ? [] : [i]));
    expect(negations.length).toBeGreaterThan(0);
    expect(Math.min(...negations)).toBeGreaterThan(Math.max(...includes));
  });
});

describe('private workspaces (E11)', () => {
  it('are skipped by discovery, so their undeclared imports never fail the run', () => {
    const names = listWorkspaces(REPO_ROOT).map((w) => w.rel);
    expect(names.length).toBeGreaterThan(0);
    // demo-plugin, electron and shell are `private: true` in this repo.
    expect(names).not.toContain('packages/demo-plugin');
    expect(names).not.toContain('packages/electron');
    expect(names).not.toContain('packages/shell');
  });

  it('every discovered workspace is genuinely non-private', () => {
    for (const ws of listWorkspaces(REPO_ROOT)) expect(ws.manifest.private).not.toBe(true);
  });
});

describe('allowlist (E12, E13)', () => {
  it('an allowlisted specifier is not reported (E12)', () => {
    const ws = fixture({}, { 'index.js': 'await import("@example-legacy/example-ext");' });
    const allowlist = [{ workspace: 'packages/fixture', specifier: '@example-legacy/example-ext', reason: 'E404 on the registry' }];

    expect(run(ws, ['index.js'], { allowlist })).toEqual([]);
    // Without the allowlist the very same input must fail — otherwise the test proves nothing.
    expect(rulesOf(run(ws, ['index.js'], { allowlist: [] }))).toEqual(['undeclared-import']);
  });

  it.each([
    ['missing reason', { workspace: 'w', specifier: 's' }],
    ['empty reason', { workspace: 'w', specifier: 's', reason: '   ' }],
    ['non-string reason', { workspace: 'w', specifier: 's', reason: 42 }],
  ])('an entry with a %s is rejected (E13)', (_label, entry) => {
    const findings = validateAllowlist([entry]);
    expect(rulesOf(findings)).toEqual(['allowlist-missing-reason']);
    expect(findings[0].severity).toBe('error');
  });

  it('the shipped allowlist is itself valid', () => {
    expect(validateAllowlist(ALLOWLIST)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * Fault handling — the vacuous-pass guards
 * ------------------------------------------------------------------ */

describe('pack failure is an error, never a silent skip (X1)', () => {
  it('reports a workspace whose npm pack fails', async () => {
    const ws = fixture({});
    writeFileSync(join(ws.dir, 'package.json'), '{ this is not valid json');

    const { files, error } = await packWorkspace(ws.dir);
    expect(error).toBeTruthy();
    expect(files).toEqual([]);
  });

  it('parsePackOutput ignores lifecycle-script noise preceding the payload', () => {
    // packages/client has a prepack step that prints build output on stdout.
    const noisy = 'vite v6.4.3 building for production...\n[plugin] discovered 9 plugins\n[{"files":[{"path":"a.js"}]}]';
    expect(parsePackOutput(noisy)?.[0]?.files?.[0]?.path).toBe('a.js');
  });

  it('parsePackOutput returns null when there is no payload, rather than guessing', () => {
    expect(parsePackOutput('vite building...\nno json here')).toBeNull();
  });
});

describe('a vacuous configuration is rejected up front', () => {
  it.each([0, -1, 1.5, Number.NaN, '8'])('rejects concurrency %p', async (concurrency) => {
    // Zero runners would check nothing and return an empty finding list, which
    // reads as a clean pass — the precise failure mode this checker exists to
    // prevent, so it must throw rather than silently succeed.
    await expect(analyzeRepository(REPO_ROOT, { concurrency })).rejects.toThrow(TypeError);
  });
});

describe('unparseable source is an error, never zero specifiers (X2)', () => {
  it('reports a syntax error instead of treating the file as import-free', () => {
    const ws = fixture({}, { 'broken.ts': 'export function ( { { unclosed' });
    const findings = run(ws, ['broken.ts']);

    expect(rulesOf(findings)).toEqual(['unparseable-source']);
    expect(findings[0].severity).toBe('error');
  });

  it('extractSpecifiers surfaces a parseError rather than an empty list', () => {
    const { specifiers, parseError } = extractSpecifiers('import { a from "x"', 'b.ts');
    expect(parseError).toBeTruthy();
    expect(specifiers).toEqual([]);
  });

  // The client's lazy full-@mdi/js chunk (a bundled CJS module) opens with a
  // deep `e.a=e.b=…=void 0` assignment chain the TS parser accepts but a
  // recursive AST walk overflowed on (CI, Node 22). Pinned on the REAL input in
  // a child node at its DEFAULT stack — vitest workers run with a larger stack,
  // so an in-process repro would pass vacuously. Build-conditional (the other
  // chunk guards skip without `dist/` too; CI builds first).
  // See change: harden-ios-safari-memory-and-ws-diagnostics.
  it('extracts from the built lazy mdi chunk without overflowing the stack', () => {
    const assets = join(dirname(SCRIPT_PATH), '..', 'packages', 'client', 'dist', 'assets');
    const chunk = existsSync(assets) ? readdirSync(assets).find((f) => /^mdi-.*\.js$/.test(f)) : undefined;
    if (!chunk) return; // no production build
    const script = [
      `import { readFileSync } from 'node:fs';`,
      `import { extractSpecifiers } from ${JSON.stringify(pathToFileURL(SCRIPT_PATH).href)};`,
      `const file = ${JSON.stringify(join(assets, chunk))};`,
      `const r = extractSpecifiers(readFileSync(file, 'utf8'), file);`,
      `process.stdout.write(JSON.stringify({ parseError: r.parseError, n: r.specifiers.length }));`,
    ].join('\n');
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    expect(res.stderr).not.toContain('Maximum call stack size exceeded');
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.parseError).toBeNull();
    expect(out.n).toBeGreaterThan(0); // its static import of the vendor chunk
  });

  it('a clean file yields specifiers and no parseError', () => {
    const src = [
      'import a from "alpha";',
      'export * from "beta";',
      'const c = await import("gamma");',
      'const d = require("delta");',
      'import type { E } from "epsilon";',
    ].join('\n');
    const { specifiers, parseError } = extractSpecifiers(src, 'x.ts');

    expect(parseError).toBeNull();
    expect(specifiers.map((s) => s.value).sort()).toEqual(['alpha', 'beta', 'delta', 'epsilon', 'gamma']);
  });
});

describe('uninstalled declared dependency (X3)', () => {
  it('is reported as unverifiable, and only as a warning', () => {
    const ws = fixture({ peerDependencies: { 'totally-absent-package-xyz': '>=1.0.0' } });
    const findings = verifyDeclaredRanges(ws, REPO_ROOT);

    expect(rulesOf(findings)).toEqual(['unverifiable-range']);
    expect(findings[0].severity).toBe('warning');
    expect(findings[0].message).toMatch(/cannot be verified/);
  });

  it('an installed dependency produces no finding', () => {
    const ws = fixture({ dependencies: { typescript: '^5.7.0' } });
    expect(verifyDeclaredRanges(ws, REPO_ROOT)).toEqual([]);
  });

  it('does not crash on the real repo, and never escalates past a warning', () => {
    for (const ws of listWorkspaces(REPO_ROOT)) {
      for (const f of verifyDeclaredRanges(ws, REPO_ROOT)) expect(f.severity).toBe('warning');
    }
  });
});

/* ------------------------------------------------------------------ *
 * Fixture hygiene
 * ------------------------------------------------------------------ */

describe('fixture cleanliness (E14)', () => {
  it('leaves no fixture directory under packages/', () => {
    const stray = listWorkspaces(REPO_ROOT).filter((w) => /fixture|vpi-/.test(w.rel));
    expect(stray).toEqual([]);
    expect(existsSync(join(REPO_ROOT, 'packages', 'fixture'))).toBe(false);
  });

  it('builds fixtures outside the repository entirely', () => {
    const ws = fixture({}, { 'index.js': '' });
    expect(ws.dir.startsWith(REPO_ROOT)).toBe(false);
  });
});

/* ------------------------------------------------------------------ *
 * The repository itself
 * ------------------------------------------------------------------ */

describe('the real repository passes the check', () => {
  it('enumerates every non-private workspace, not a sample', () => {
    // Guards the planning-time gap: 6 workspaces were sampled, 32 exist.
    expect(listWorkspaces(REPO_ROOT).length).toBeGreaterThanOrEqual(30);
  });

  // The full-repository CLI run lives in `dependency-declarations.test.mjs`
  // (P1), which asserts the exit code and the runtime budget together. Running
  // it here too would pack 32 workspaces a second time, and the resulting CPU
  // spike starves unrelated 5s-timeout tests sharing the run.
});
