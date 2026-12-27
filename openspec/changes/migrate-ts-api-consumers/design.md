## Context

`upgrade-typescript-7` lands first. It bumps the compiler alias `typescript-7` to
7.1.2, fixes two type-check gates and leaves `typescript` 5.9.3 in place for the
API users. This change removes 5.9.3. Its content was planned there and moved
here; the numbers D2, D6-D8, task groups 5-7 and test rows E5-E8 are kept.

### What still uses `typescript` 5.9.3

18 files use its JavaScript API. A 19th, `tsc7-wrapper.test.mjs`, only asserts
that the 5.x API is there:

| Kind | Files |
|---|---|
| Codegen (2) | `bus-client/src/codegen/generate-verbs.ts`, `mcp-server-plugin/codegen/generate-tools.ts` |
| Repo scripts (5) | `check-client-sinks`, `check-mockups`, `check-plugin-boundary`, `host-api-surface`, `verify-published-imports` (all `.mjs`) |
| Tests (12) | `scripts/__tests__/tsc7-wrapper.test.mjs` (asserts that the 5.x API is present); 4 under `client/src/lib` and `client/src/components/connectivity`; `server` `push-dispatcher` and `mcp-manifest-completeness`; `dashboard-plugin-runtime` `runtime-surface-split`; `kb` `engine-row-closure`; `mockup-loop` `mock-site-core`; `tix` and `tix-api` `boundary` |

Five of them need a program, type checker or language service (`generate-verbs`,
`generate-tools`, `host-api-surface`, `mcp-manifest-completeness`,
`runtime-surface-split`). The rest parse syntax or read configuration.

Three tests also run the 5.9 compiler: `viewer-registry.test.tsx:270` and
`pi-extension-api.test.ts:15` on a small probe file, and
`tsc7-wrapper.test.mjs:135` to compare emitted files. Editors use the workspace
5.9 language service.

### What does not use `typescript` at all

- `knip` 6.33 parses with `oxc-parser`. Vite, `tsx` and `jiti` do not depend on
  it.
- The repo has no direct `tsup`, `vue-tsc`, `astro check` or `.d.ts` bundler.
- `pi-blackhole` 0.6.0 (latest; dev dependency of `context-manager`) depends on
  exactly `typescript` 6.0.3 and on `tsup` 9, which gets its own 6.0.3 copy.
  Only their build scripts use it, and those never run here
  (`allowBuilds: pi-blackhole: false`).
- The lockfile has two peers on `typescript`, both optional: `i18next`
  (docs-site) accepts `^5 || ^6 || ^7`, `tsup` accepts `>=4.5.0`. **No package
  forces a 5.x copy.**
- `app-kit`, `team-app`, `team-plugin` and `welcome` declare `typescript` but
  never import it. D8 removes the entry.

### Do the other upgrades need `typescript` 5.x, or its absence?

Checked on 2026-12-27 for `bump-runtime-security-advisories` and all `upgrade-*`
changes: no. They run type-checks through `scripts/tsc7.mjs`, and none adds an
import of `typescript`. The target packages declare no dependency or peer on
`typescript` (`npm view`), and the refreshed lockfile of the security bump keeps
the same three versions as today. So this change can land before, between or
after them. Transitive dependencies of the later upgrades were not all resolved
together (`unverified`); task 7.3 checks the result with `pnpm why`.

Outside that group, `add-plugin-connector-kit` task 3a.1 plans a new test that
copies the harness of `runtime-surface-split.test.ts`. If it lands first, that
test is one more API user to rewrite. The test from task 7.1 finds it.

## Goals / Non-Goals

**Goals:**
- One declared TypeScript version, a 7.x release.
- The same result from every gate script, generator and test as with 5.9.

**Non-Goals:**
- Removing the nested 6.0.3 copies of `pi-blackhole`. A pnpm override could
  force 7.1.2 on it, against its exact pin, to save about 48 MB of disk.
- Any `tsconfig` or compiler version change.

## Decisions

### D2: Move the API users to the 7.1 API (owner decision 2026-12-27)

The owner chose one TypeScript version over the draft's recommendation to stay
on 5.9, and made the rewrite its own change right after `upgrade-typescript-7`,
so that no security fix waits for it. D6-D8 describe the rewrite.

*Rejected: stay on 5.9.* No work, but two versions stay and 5.9 gets no more
fixes.

*Rejected: TypeScript 6.0.3.* It still leaves two versions, and it is the last
release with the old API. Tested by redirecting `typescript` to 6.0.3: most
files work, `host-api-surface` prints four types differently and one
`viewer-registry` probe fails.

### D6: How the 18 files move to the 7.1 API

**What 7.1.2 offers** (package and `microsoft/TypeScript` read at `v7.1.2`):

| Question | Answer |
|---|---|
| Entry points | `typescript/sync`, `typescript/async` (same API, promises), `typescript/ast` (nodes, `is*` guards, scanner), `typescript/fs` (virtual files). `typescript` itself exports only the version |
| Stability | The `/unstable` prefix was removed before 7.1 beta (PR 64681). The API lead states in issue 64709: after 7.1 stable, all changes stay backward compatible during 7.x. Only `typescript/wasm` is marked experimental |
| How it runs | The client starts the native compiler as a child process. The sync client reads the pipe with `fs.readSync`; on Windows it uses a named pipe |
| AST | A local copy with `forEachChild`, `parent`, `getText`, `getStart` and line positions as methods |
| Checker | `program.getProject().checker`: every checker call used here exists |
| Printing | `checker.typeToString` with the same format flags; also a `printer` |
| Diagnostics | Syntactic, semantic and suggestion diagnostics per program; plain objects with `pos`, `end`, `text` |
| Missing here | `createSourceFile` and `forEachChild` as free functions, `preProcessFile`, `ts.sys`, `sourceFile.parseDiagnostics`, a language service host |

**Renames that apply everywhere:**

| 5.9 | 7.1 |
|---|---|
| `ts.createSourceFile(name, text, target, true, kind)` | `parseSource(name, text, kind)` (below) |
| `ts.forEachChild(n, f)` | `n.forEachChild(f)` |
| `isStringLiteralLike`, `isTypeAssertionExpression` | `isStringLiteralLikeNode`, `isTypeAssertion` |
| `ts.createProgram(files, options)`, `program.getTypeChecker()` | `api.createProgram(files, options)`, `program.getProject().checker` |
| `type.isUnion()`, `type.types`, `type.isStringLiteral()` | `type.isUnionType()`, `type.getTypes()`, `type.isStringLiteralType()` |
| `type.symbol`, `type.aliasSymbol`, `type.aliasTypeArguments` | `type.getSymbol()`, `type.getAliasSymbol()`, `type.getAliasTypeArguments()` |
| `checker.getTypeOfSymbolAtLocation(s, s.valueDeclaration)` | `checker.getTypeOfSymbol(s)` |
| `symbol.valueDeclaration` (a node) | a handle: `.path` directly, `.resolve(project)` for the node |

**File by file.** All 18 were rewritten in a copy of the repo at `HEAD` where
`typescript` is 7.1.2 and 5.9 cannot be resolved. None is impossible.

| # | File | How | Result |
|---|---|---|---|
| 1 | `scripts/check-client-sinks.mjs` | renames | same output, 1597 files |
| 2 | `scripts/check-mockups.mjs` | renames | tests pass |
| 3 | `scripts/check-plugin-boundary.mjs` | renames; `preProcessFile` becomes a walk over import, export, `import =`, `import()`, `require()` and import types | same output on the repo, see trap 1 |
| 4 | `scripts/verify-published-imports.mjs` | one in-memory program per file gives the tree and `getSyntacticDiagnostics`; `parseConfigFileTextToJson` moves to `api` | identical result on all 11,533 source files |
| 5 | `scripts/host-api-surface.mjs` | renames; strip the `React.` prefix that 7.x prints | committed snapshot unchanged |
| 6 | `bus-client/src/codegen/generate-verbs.ts` | renames | `verbs.ts` byte-identical |
| 7 | `mcp-server-plugin/codegen/generate-tools.ts` | renames; JSDoc text through `getTextOfJSDocComment` | `tools.ts`: 2 lines change `enum` order, see trap 3 |
| 8 | `client/.../connectivity/__tests__/secure-context-scan.test.ts` | renames; comment ranges from `typescript/ast` | passes |
| 9-11 | `client/src/lib/__tests__/`: `aligned-surfaces-no-literals`, `card-pill-surfaces-no-literals`, `ui-copy-no-spawn` (`.test.ts`) | renames | pass |
| 12 | `dashboard-plugin-runtime/.../runtime-surface-split.test.ts` | program; the language service host becomes a `createFileSystemLayer` with the virtual file and `getSuggestionDiagnostics` | passes, code 6385 still reported |
| 13 | `kb/.../engine-row-closure.test.ts` | renames | passes |
| 14 | `mockup-loop/.../mock-site-core.test.ts` | `api.parseConfigFile` and `api.createModuleResolver` | passes |
| 15 | `server/.../mcp-manifest-completeness.test.ts` | as 6 | passes |
| 16 | `server/.../push-dispatcher.test.ts` | renames | passes |
| 17-18 | `tix-api/src/api/__tests__/boundary.test.ts`, `tix/src/cli/__tests__/boundary.test.ts` | renames | pass |

None needs a way around the TypeScript API. Two more tests run the 5.9 compiler,
not its API: `viewer-registry.test.tsx` resolves `typescript/lib/tsc.js`, which
7.x does not export. It switches to `bin/tsc` and runs in its temp directory,
because 7.x rejects a file argument next to a `tsconfig.json`.
`pi-extension-api.test.ts` passes unchanged.

With the rewrite, 21 test files (460 tests) pass, and the root type-check shows
no error in a rewritten file. The diff is about 240 added and 195 removed lines.

**Shared helper.** `scripts/lib/parse-source.mjs` exports `parseSource(fileName,
text, scriptKind?)`. It starts one compiler process per Node process on first
use and releases the file lease at once. `parse-source.d.mts` holds its types;
without it the package tests fail with TS7016. Files 1-3, 8-11, 13 and 16-18 use
it. Package tests already import from the root `scripts/`
(`pi-version-skew.test.ts:14`).

**Traps the spike hit:**

1. `preProcessFile` is a text scanner and takes no file name. The parser needs
   the right one: read as TSX, a `.ts` file with a `<T>x` cast loses the imports
   after it. And `import("x" as string)` must be unwrapped, or the edge is lost.
   In exchange the walk finds `export * as ns from "x"`, which 5.9 missed, and
   no longer reports an import inside a regular expression or a template string.
   7 of 11,533 files differ, all for these reasons, and no plugin edge changes.
2. `api.transpileModule` with `reportDiagnostics` looks right for file 4, but it
   crashes the compiler process on `.d.ts` files. Use a program.
3. In file 7, a JSDoc `comment` is no longer a string. The old `typeof` test
   turned `@minimum 1` into `0` without an error. Version 7 also sorts union
   members, so `["steer","followUp"]` becomes `["followUp","steer"]`, and the
   `status` list check in `tools.test.ts` must ignore order.
4. Unreleased file leases make each later parse of the same file name slower:
   `check-plugin-boundary` took 15 s, and 7.5 s with release (5.9: 5.4 s).

A missing or crashed compiler process throws in the caller, so a gate script
exits non-zero. Checked with an executable that does not exist and with one that
exits at once.

*Rejected: `typescript/async`.* Every caller is synchronous today.
*Rejected: `oxc-parser` for the 12 syntax-only files.* A second parser and a new
direct dependency, while six files need the checker or compiler options anyway.

### D7: Rewrite through the alias first, switch the name last

Groups 5 and 6 import from `typescript-7/sync` and `typescript-7/ast`. Both
versions are installed then, so every commit is green and reverts alone. Group 7
renames the imports and removes 5.9 in one commit.

### D8: `typescript` becomes 7.1.2, the alias goes away

Root, `bus-client` and `mcp-server-plugin` declare `"typescript": "7.1.2"`.
`app-kit`, `team-app`, `team-plugin` and `welcome` drop the entry. A lockfile-only
install of these manifests leaves `typescript` 7.1.2 and the nested 6.0.3, and
no 5.x.

*Rejected:* dropping `typescript` and keeping only the alias. pnpm could then
hoist the 6.0.3 copy to the root, and `import "typescript"` would silently load it.

With 5.9 gone, two checks lose their baseline and are removed from
`tsc7-wrapper.test.mjs`: E6 (`typescript` stays 5.x) and E8 (emit equals 5.9,
including the row that `upgrade-typescript-7` adds in its task 3.1). Emit parity was a question about the switch
from 5.x, and task 3.2 there answers it for 7.0.2 to 7.1.2.

### Reference patch

`rewrite.patch` is the diff from the spike (22 files, 56 KB). It applied cleanly
to `43d5095ca`. It holds the 18 API users, the shared helper,
`viewer-registry.test.tsx` and the regenerated `tools.ts`. Two things differ from
the tasks:

- It imports `typescript/...`, the final names. Groups 5 and 6 need
  `typescript-7/...` (D7).
- It has no manifests, lockfile, `scripts/tsc7.mjs` or new tests, and not the
  order-independent `status` check in `tools.test.ts`.

The tasks decide. If a file changed since, redo the edit by hand.

## Seams under test

| Seam | Kind | Existing exemplar |
|---|---|---|
| Declared `typescript` versions and import specifiers in tracked files | file content | `scripts/__tests__/tsc7-wrapper.test.mjs` E6 (replaced) |
| Generator output against the committed file | process start, file output | same file, E9 |
| `extractSpecifiers(text, fileName)` | function | `scripts/__tests__/verify-published-imports.test.mjs` |
| `check-plugin-boundary` edges of a temp tree | function | `scripts/__tests__/check-plugin-boundary.test.mjs`, "reports all 8 forms" |

## Risks / Trade-offs

- [The rewrite gives users nothing and touches about 30 files] → accepted cost of
  having one version.
- [The sync client is new and starts a process; it ran only on macOS arm64] →
  `unverified` on Linux and Windows. Pull request CI covers Linux; the
  `unit-windows` job runs only when it is selected, so task 7.8 asks for a full run.
- [A 7.x minor could still change type printing or union order] → the API promise
  covers calls, not printed text. The host API snapshot and the generator tests
  then fail visibly, and the pin is exact.
- [`check-plugin-boundary` gets about 2 s slower] → accepted.
- [Editors set to the workspace TypeScript lose the 5.9 language service] → 7.x
  has no `tsserver.js`; use the editor's TypeScript 7 support. The repo ships no
  editor setting.

## Migration, compatibility and rollback

- **Migration and compatibility:** no data or public API migrates. Two MCP
  tool schemas list the same `enum` values in another order.
- **Rollback:** revert group 7 first (it restores 5.9 and the alias), then
  groups 6 and 5 if needed. After group 7, `pkgName` in `tsc7.mjs` no longer has
  a 5.9 to fall back to.

## Spec check

`spec-collateral.mjs` lists only shared-identifier matches. The boundary specs
name `check-plugin-boundary`, whose edges stay the same, and "Host API surface
snapshot gate" keeps its snapshot (task 6.4).

The change removes "TypeScript 7 compiles, TypeScript 5.x serves the JS API" and
adds a successor with the same type-check, wrapper and bin-link rules. The
switch-over scenario goes, because it needs a 5.9 build. The old "SHALL NOT
change the emitted files" clause is about the switch from 5.x to 7, checked at
the switch-over (#874, 2026-10-12).

"Filtered type-checks fail closed" from `upgrade-typescript-7` names the
compiler, not the alias, so it still holds when the alias is gone.

## Open Questions

None.
