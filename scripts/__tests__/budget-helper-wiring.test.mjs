/**
 * L-37 (test-plan, change: migrate-budget-assertions, design D3): static wiring contract for the shared helpers a
 * MOVE+SPLIT / MOVE leaves behind. One manifest row per D3 named target: the helper module exists, the blocking file
 * and its `.budget.` sibling BOTH import it (the relative specifier resolves), and neither sibling re-declares a
 * top-level `function` / `const` / `class` with a name the helper exports. Scope is the named targets only: no generic
 * lint, no carve-out marker. A helper whose state a module-level `beforeEach` reassigns is COPIED, not extracted (L-39,
 * a review item), so it has no row here.
 *
 * Each package group appends its rows to `TARGETS` (task 3.8 wrote the server rows; the integration pass added the
 * remaining D3 named targets of groups 6, 7, 11, 12, 13).
 * Source text only: nothing is executed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * One row per D3 named helper: `helper` and every `pairs` entry are repo-relative; a pair is [blocking, budget sibling].
 * `budgetOnly` lists budget files that import the helper with no blocking counterpart (the timing helpers).
 */
export const TARGETS = [
  {
    helper: 'packages/server/src/model-proxy/__tests__/helpers/auth-coordination-fixture.ts',
    pairs: [
      [
        'packages/server/src/model-proxy/__tests__/internal-auth-storage-coordination.test.ts',
        'packages/server/src/model-proxy/__tests__/internal-auth-storage-coordination.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/server/src/attachments/__tests__/helpers/photo-like-png.ts',
    pairs: [
      [
        'packages/server/src/attachments/__tests__/display-fit-perf.test.ts',
        'packages/server/src/attachments/__tests__/display-fit-perf.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/server/src/__tests__/helpers/status-all-fixture.ts',
    pairs: [
      [
        'packages/server/src/__tests__/openspec-poll-worker-dependencies.test.ts',
        'packages/server/src/__tests__/openspec-poll-worker-dependencies.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/server/src/test-support/contention-rig.ts',
    pairs: [
      [
        'packages/server/src/__tests__/contention-performance.test.ts',
        'packages/server/src/__tests__/contention-performance.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/server/src/__tests__/helpers/directory-service-readiness-kit.ts',
    pairs: [
      [
        'packages/server/src/__tests__/directory-service-readiness.test.ts',
        'packages/server/src/__tests__/directory-service-readiness.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/extension/src/__tests__/helpers/credential-guard-harness.ts',
    pairs: [
      [
        'packages/extension/src/__tests__/credential-guard.test.ts',
        'packages/extension/src/__tests__/credential-guard.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/extension/src/__tests__/helpers/project-trust-fixtures.ts',
    pairs: [
      [
        'packages/extension/src/__tests__/project-trust.test.ts',
        'packages/extension/src/__tests__/project-trust.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/extension/src/__tests__/helpers/connection-fakes.ts',
    pairs: [
      [
        'packages/extension/src/__tests__/connection-dropped-frames.test.ts',
        'packages/extension/src/__tests__/connection-dropped-frames.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/extension/src/__tests__/helpers/auto-start-deps.ts',
    pairs: [
      [
        'packages/extension/src/__tests__/server-auto-start-guarded.test.ts',
        'packages/extension/src/__tests__/server-auto-start-guarded.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/extension/src/path-gate/__tests__/helpers/handler-harness.ts',
    pairs: [
      [
        'packages/extension/src/path-gate/__tests__/handler-carveout.test.ts',
        'packages/extension/src/path-gate/__tests__/handler-carveout.budget.test.ts',
      ],
      [
        'packages/extension/src/path-gate/__tests__/handler.test.ts',
        'packages/extension/src/path-gate/__tests__/handler.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/client/src/lib/__tests__/helpers/selection-dom.ts',
    pairs: [
      [
        'packages/client/src/lib/__tests__/chat-virtual-rows.test.ts',
        'packages/client/src/lib/__tests__/chat-virtual-rows.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'scripts/__tests__/helpers/spec-collateral-fixtures.mjs',
    pairs: [],
    // the blocking cases moved to packages/openspec-pipeline (own fixtures over the package CLI);
    // the wrapper-CLI budget copy is the only consumer left
    budgetOnly: ['scripts/__tests__/spec-collateral.budget.test.mjs'],
  },
  {
    helper: 'scripts/__tests__/helpers/build-test-index.mjs',
    pairs: [
      [
        'scripts/__tests__/select-affected-tests-graph.test.mjs',
        'scripts/__tests__/select-affected-tests-graph.budget.test.mjs',
      ],
    ],
  },
  {
    helper: 'scripts/__tests__/helpers/client-run.mjs',
    pairs: [
      [
        'scripts/__tests__/client-isolate-gate.test.mjs',
        'scripts/__tests__/client-isolate-gate.budget.test.mjs',
      ],
    ],
  },
  {
    helper: 'packages/agent-teams-plugin/src/server/openspec/__tests__/helpers/lifecycle-harness.ts',
    pairs: [
      [
        'packages/agent-teams-plugin/src/server/openspec/__tests__/lifecycle.test.ts',
        'packages/agent-teams-plugin/src/server/openspec/__tests__/lifecycle.budget.test.ts',
      ],
    ],
  },
  {
    helper: 'packages/untrusted-content-guard/src/__tests__/test-support/scan-timing.ts',
    pairs: [],
    // both consumers are budget files (the timing helpers have no blocking caller)
    budgetOnly: [
      'packages/untrusted-content-guard/src/__tests__/scan-perf.budget.test.ts',
      'packages/untrusted-content-guard/src/__tests__/scanner.budget.test.ts',
    ],
  },
];

const EXPORT_RE = /^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;

/** Value names the helper source exports (`export function|const|let|class`). */
export function exportedNames(src) {
  return [...src.matchAll(EXPORT_RE)].map((m) => m[1]);
}

/** Specifiers of every `import … from "<relative>"` / `import "<relative>"` in `src`. */
export function relativeImports(src) {
  return [...src.matchAll(/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm)].map((m) => m[1]);
}

/** True when the relative `spec` imported from `fromFile` resolves to `helperFile` (`.js` → `.ts`/`.mjs` mapped). */
export function specResolvesTo(fromFile, spec, helperFile, exists = existsSync) {
  const base = resolve(REPO_ROOT, dirname(fromFile), spec);
  const target = resolve(REPO_ROOT, helperFile);
  const stripped = base.replace(/\.(?:[cm]?js|[cm]?ts)$/, '');
  const candidates = [base, `${stripped}.ts`, `${stripped}.mjs`, `${stripped}.js`, `${base}.ts`, `${base}.mjs`];
  return candidates.some((c) => c === target && exists(c));
}

/** Names `names` that `src` declares at top level (column 0: `function` / `async function` / `const` / `let` / `class`). */
export function redeclared(src, names) {
  return names.filter((n) => new RegExp(`^(?:export\\s+)?(?:async\\s+)?(?:function\\*?|const|let|class)\\s+${n.replace(/\$/g, '\\$')}\\b`, 'm').test(src));
}

/** Violations of the wiring contract for one manifest row (empty = wired). */
export function wiringViolations(target, read = (p) => (existsSync(join(REPO_ROOT, p)) ? readFileSync(join(REPO_ROOT, p), 'utf8') : null), exists = existsSync) {
  const out = [];
  const helperSrc = read(target.helper);
  if (helperSrc === null) return [`${target.helper}: helper module is missing`];
  const names = exportedNames(helperSrc);
  for (const file of [...target.pairs.flat(), ...(target.budgetOnly ?? [])]) {
    const src = read(file);
    if (src === null) {
      out.push(`${file}: file is missing`);
      continue;
    }
    if (!relativeImports(src).some((s) => specResolvesTo(file, s, target.helper, exists))) out.push(`${file}: does not import ${target.helper}`);
    for (const n of redeclared(src, names)) out.push(`${file}: re-declares \`${n}\`, which ${target.helper} exports`);
  }
  return out;
}

describe('L-37: shared helpers are imported by BOTH halves of a split, never re-declared', () => {
  it.each(TARGETS.map((t) => [t.helper, t]))('%s', (_helper, target) => {
    expect(wiringViolations(target)).toEqual([]);
  });

  it('every manifest pair is a blocking file and its `.budget.` sibling', () => {
    for (const { pairs } of TARGETS) {
      for (const [blocking, budget] of pairs) {
        expect(budget).toBe(blocking.replace(/\.test\.([cm]?[jt]sx?)$/, '.budget.test.$1'));
      }
    }
  });

  it('falsifier: a pair that both declare `makeSession` is flagged, as is a pair missing the import', () => {
    const helper = 'pkg/__tests__/helpers/kit.ts';
    const files = {
      [helper]: 'export function makeSession() {}\nexport const other = 1;\n',
      'pkg/__tests__/a.test.ts': 'import { makeSession } from "./helpers/kit.js";\nfunction makeSession() {}\n',
      'pkg/__tests__/a.budget.test.ts': 'const other = 2;\n',
    };
    const read = (p) => files[p] ?? null;
    const exists = (p) => p === resolve(REPO_ROOT, helper);
    const v = wiringViolations({ helper, pairs: [['pkg/__tests__/a.test.ts', 'pkg/__tests__/a.budget.test.ts']] }, read, exists);
    expect(v).toEqual([
      'pkg/__tests__/a.test.ts: re-declares `makeSession`, which pkg/__tests__/helpers/kit.ts exports',
      'pkg/__tests__/a.budget.test.ts: does not import pkg/__tests__/helpers/kit.ts',
      'pkg/__tests__/a.budget.test.ts: re-declares `other`, which pkg/__tests__/helpers/kit.ts exports',
    ]);
  });

  it('a missing helper module is reported', () => {
    expect(wiringViolations({ helper: 'nowhere/kit.ts', pairs: [] })).toEqual(['nowhere/kit.ts: helper module is missing']);
  });
});
