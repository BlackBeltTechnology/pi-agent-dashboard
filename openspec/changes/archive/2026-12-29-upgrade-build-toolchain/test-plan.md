# Test Plan — upgrade-build-toolchain

Stage: design   Generated: 2026-12-27

Sources: the `client-build-config` delta (2 requirements, 7 scenarios), design
D1-D9 and the breaking changes listed in design.md. Rows cover only behaviour
that this upgrade can break, or that this change adds.

No open gaps. The owner confirmed D1, D7 and D9 on 2026-12-27.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | client-build-config "Built chunks have no import cycle"; D4 | EP (real build / 2-chunk cycle / 3-chunk cycle / dynamic back edge) | L1 | automated | `packages/client/dist/assets` and three small fixtures | follow the static imports of every chunk | real build and dynamic back edge: no cycle; each cycle fixture fails naming all its chunks |
| E2 | client-build-config "The built client starts in a real browser" (CI runs it, a missing browser fails); D3 | decision table | L1 | automated | committed `ci.yml`; copies with the boot check missing, with `if:`, with `continue-on-error`, or before the build | `ci.yml` contract test | committed file passes with one Chromium install and an unconditional boot check after the build; the unit job installs Chromium for the X1 test file; each copy fails naming the problem |
| E3 | D7, external `require` in a plugin bundle | EP (CommonJS dependency on host modules) | L1 | automated | fixture entry that uses a CommonJS file with `require("react")` and `require("react/jsx-runtime")` | `buildDashboardClient`, then import the built `index.js` in a child Node process, with the workspace's `react` and `react-dom` linked beside it | import works, the component renders with the linked React (a leftover `require` fails on the call, not on module lookup), the bundle imports `react` by bare name and holds no React code |
| E4 | D6, lock flag per Vite version | BVA at 8.4.0 | L1 | automated | projects with a hand-written `node_modules/vite/package.json` of version 6.4.6, 8.3.8, 8.4.0, 9.0.0 | start through `serve_mock_site` and `serve-cli.mjs` | both pass `--bypass-lock` for 8.4.0 and 9.0.0 only |
| E5 | Vite 7 treats `optimizeDeps.entries` as globs | EP (glob characters in the path) | L1 | automated | project directory named `[x] (y)`; one mock alone imports one npm package | start the mock-site server, request no page | the optimizer's `_metadata.json` lists that package |
| E6 | parallel-test-execution "Retried test is attributable" on Vitest 5 | state-transition (fail → retry → pass) | L1 | automated | fixture with a test that fails once and a test that passes, `retry: 1` | child Vitest run with the JSON reporter | first test `passed` with one `failureMessages` entry, second with none; the documented `jq` filter selects only the first |
| E7 | D6, safe Vite versions | BVA | L1 | automated | 6.4.5, 6.4.6, 7.3.7, 7.3.8, 8.0.0, 8.1.6, 8.3.6, 8.3.99, 8.4.0, 8.4.6 | `semver.satisfies` on the peer range; `isLanSafeVite` | both accept exactly 6.4.6, 7.3.8, 8.4.0, 8.4.6 |
| E8 | D5, self-contained Electron main bundle on Rolldown | EP (Node module / missing module) | L1 | automated | `vite.main.config.ts` with fixture entries that bundle `try { require("stream") }` and `try { require("missing-optional") }` | Vite build without Forge | first builds and runs in Node with a working `stream`; second fails in `mainBundleGuard` naming `missing-optional` |
| E9 | D7, scaffold and preset agree | range inclusion | L1 | automated | `package.json` from `augment` for a project without `vite`; `package.json` from `new`; next steps of `augment` | compare the ranges with `semver` | `vite` range from `augment` lies inside the preset's peer range; `vitest` range from `new` allows the root version and not 2.x; the next steps name the needed Vite version |
| E10 | plugin-react 5 no longer deduplicates React | invariant | L1 | automated | `packages/client/dist`; a fixture chunk | count `takes an object of state variables` (only in React's core file) over `assets/` and `host/` | exactly one occurrence; a fixture chunk with two fails |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Goal "the first page loads no more than today"; D2 | BVA (upper limit) | L1 | automated | one production build, in `mdi-chunk-size.test.ts` (a file size, not a time, so it may block) | gzip bytes of all landing-graph scripts ≤ the bytes recorded in task 1.1 (spike: 1,147 kB; plain swap 2,551 kB) | per build |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | client-build-config "Page renders without a server API" | state-convergence | ci | automated | the built client; `/api` and `/ws` answered with 404 | `boot-check.mjs` opens `/` in Chromium | the dashboard shell is in the page, no uncaught error |
| F2 | client-build-config "Host modules load" | EP over the import map | ci | automated | every specifier of the server's import map | `boot-check.mjs` imports each in the page | every import has at least one export; `useState` works in a component rendered by `react-dom/client` |
| F3 | client-build-config "Strict security policy with Trusted Types enforced" | invariant | ci | automated | policy headers from `registerCsp` in `enforce` mode | `boot-check.mjs` creates a Monaco editor with JSON content | text rendered, editor and JSON workers started, no `securitypolicyviolation` event |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | client-build-config "Broken chunk order is caught", and a missing browser fails | fault injection | L1 | automated | entry throws; page stays empty without an error; one `/host/` module missing; inline event handler breaks the policy; no browser installed | `boot-check.mjs` as a child process on small broken builds | exit 1 within the time limit; output has the browser's error, "page stayed blank", the module name, the violated directive, or the install command; no process or port is left |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | new default browser target and CSS minifier | visual, real device | — | manual-only | iPhone or iPad, iOS 16.4 or later, through a tunnel | open a chat, a text file, a diff and a formula | [judgment: looks and feels like the previous release] |

---

## Covered by existing tests (no row)

- Lazy libraries stay off the first page: `lazy-feature-preload`,
  `mdi-chunk-size`, `monaco-chunk-size`, `markdown-chunk-size`,
  `eml-bundle-exclusion`. 8 of these 54 tests failed on the plain swap.
- `react-syntax-highlighter` shares the `markdown` chunk: `eml-bundle-exclusion`.
- CSS parse errors and the two dynamic-import lines: the "Build" step of
  `ci.yml`. The message texts are the same on Vite 8.
- Test files per phase: `select-affected-tests-graph.test.mjs` (`keeper.test.ts`
  must be in the real-process phase).
- `--exclude` reaching another project: `slow-tier-lane.test.mjs` E22 and E24.
- Reporters, report paths and retry counts: `test-report-switch.test.mjs`.
- Errors outside a test: `vitest-outside-errors.test.mjs`.
- Two mock sites of one project: `mock-site-inherited-base.test.ts`. It failed
  in the spike because of the new lock.
- Vite 6 projects of the mock site: `qa/tests/75-mock-site-lifecycle.sh`.
- No React and no host singleton in a plugin bundle: `vite-plugin.test.ts` (a)-(f).
- Scaffolded plugin build with the real command, and an author's own `vite`
  version is kept: `render-augment.test.ts`.
- Client build after `npm install --omit=dev` at the repo root:
  `qa/tests/15-omit-dev-build.sh` (task 6.4).
- Preload file names: `forge-config-windows-version.test.ts`.
- Packaged Electron app starts: the launch checks of `ci-electron.yml` (task 6.2).

---

## Coverage summary

- Requirements covered: 2/2 of the delta, D2-D7; D8 and D9 use existing tests
- Scenarios by class: edge 10 · perf 1 · frontend 3 · error 1 · manual 1
- Scenarios by level: L1 12 · ci 3 · manual 1
- Scenarios by disposition: automated 15 · manual-only 1

## New infra needed

- `packages/client/scripts/boot-check.mjs` and its step in `ci.yml` (tasks 4.5-4.8)
