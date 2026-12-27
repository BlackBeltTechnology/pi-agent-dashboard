# Test Plan — migrate-ts-api-consumers

Stage: design   Generated: 2026-12-27

Sources: the ADDED `code-quality-loop` requirement and the traps in design D6.
The rows moved from `upgrade-typescript-7` and keep their ids, so E1-E4 are
there. No clarification gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E5 | code-quality-loop "TypeScript 7 compiles and serves the compiler API" (An older compiler API cannot return) | EP (allowed / forbidden declaration and specifier) | L1 | automated | root and `packages/*/package.json`, installed `typescript/package.json`, all tracked source files | read them | installed version is 7.x; no `typescript-7`, no other `typescript` range; no import or require of bare `typescript` or `typescript-7` |
| E6 | D6 trap 3, generators give the same output | comparison with a stored result | L1 | automated | committed `verbs.ts`, `tools.ts`, `verb-tiers.generated.ts` | run both generators | both exit 0; all three files byte-identical |
| E7 | D6 trap 2, an unreadable file is never "no imports" | EP over file kinds (declaration, broken declaration, CommonJS) | L1 | automated | (a) `x.d.ts` with import type and `export * from`; (b) `x.d.ts` with a syntax error on line 3; (c) `x.cjs` with `require()` | `extractSpecifiers(text, fileName)` | (a), (c) specifiers with lines; (b) no specifiers, `parseError` with `(line 3)` |
| E8 | D6 trap 1, no plugin edge is lost | decision table (import form × file kind) | L1 | automated | temp tree: (a) `export * as r from`; (b) `import("..." as string)`; (c) `import()` after a `<T>x` cast in a `.ts` file; (d) an `import "..."` only inside a regular expression | `check-plugin-boundary` with `--no-allowlist` | (a), (b), (c) are edges; (d) is not |

---

## Already covered, no new row

- The 11 rewritten test files are their own check. Each has cases that must find
  something, so an empty parse fails them.
- Host API snapshot unchanged: `host-api-surface.test.mjs` "is current vs source".
- JSDoc bounds 1 and 200: `tools.test.ts` E28.
- Deep nesting in a bundled chunk: `verify-published-imports.test.mjs` "without
  overflowing the stack".
- The four gate scripts on real input: their existing tests and CI steps.

## Coverage summary

- Requirements covered: 1/1, D6, D8. E5 covers the new scenarios of the
  requirement; the others keep their existing tests
- Scenarios by class: edge 4 · perf 0 · frontend 0 · error 0
- Scenarios by level: L1 4
- Scenarios by disposition: automated 4 · manual-only 0

## New infra needed

- none
