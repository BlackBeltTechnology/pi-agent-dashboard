## Context

Motivation is in proposal.md. The facts below come from a spike on 2026-12-27:
a copy of `develop` (`a5e7e83ef`) in `/tmp` with the target versions
installed, Node 26.13.1, macOS arm64, Playwright Chromium. The spike was
deleted afterwards. It used today's lockfile, not the blocker's result.
Facts marked *(small build)* come from later builds of tiny fixtures with Vite
8.4.6 and Vitest 5.1.2, also deleted.

### Versions

- Node: `vitest` 5 needs `^22.12 || ^24 || >=26`, `jsdom` 31 needs
  `^22.22.2 || ^24.15 || >=26`. The repo needs `>=26 <27`, so nothing changes.
- Peers: plugin-react 6 needs Vite 8. `vitest` 5 accepts Vite `^6.4 || ^7 || ^8`.
  `jest-dom` 8 needs `vitest` 5. `@tailwindcss/vite` 4.3 accepts Vite 8.
- The critical Vite advisory GHSA-p4f5-76q4-ffq7 also covers 8.0.0-8.1.6,
  8.2.0-8.2.4 and 8.3.0-8.3.6. GitHub lists none for the target versions.
- All targets are MIT and older than pnpm's default one-day release age.
- Native code: Rolldown and Lightning CSS binaries exist for every platform we
  support. Their floors are macOS 10.12 (x64) and 11.0 (arm64), and glibc 2.16.
  Neither needs an install script, so `allowBuilds` is unchanged.
- The repo used Vite 8 from 2026-04-01 (`vite8-rolldown-migration`) and went
  back to 6 in the monorepo restructure `8ce152cae`. No reason is recorded.

### Client build

| | Vite 6 today | Vite 8, plain swap | Vite 8, D2 rules |
|---|---|---|---|
| Build time | 20.6 s | 1.4 s | 1.2 s |
| JS on the first page (gzip) | 1,147 kB | 2,551 kB | 1,112 kB |
| Files on the first page | 9 | 143 | 8 |
| Existing chunk tests | 54 pass | 8 of 54 fail | 54 pass |
| Page starts in Chromium | yes | not tested | yes |

- Cause: Vite 8 turns `manualChunks` into a Rolldown group that also takes
  every dependency of its members. `monaco` and `diff` then hold modules that
  the first page needs.
- With `includeDependenciesRecursively: false`, the page stayed blank
  (`c is not a function`), while 53 of 54 chunk tests passed.
  `strictExecutionOrder: true` repaired it but added 11% to the first page.
- `packages/flows-plugin/src/client/index.tsx:28` re-exports `FlowGraph`.
  Rollup dropped that unused edge; Rolldown keeps it.
- Rolldown has no "Circular chunk" message, so the grep in `ci.yml` can no
  longer fail. It still prints the dynamic-import message, with the same text.
  Today's build prints it for two modules (`session-hover-intent.ts`,
  `worktree-runners.ts`), and so does the new one. This change leaves them.
- With D2, the strict policy and Trusted Types in `enforce` mode, Monaco and
  its two workers ran with no violation. The nonce is added by the server
  (`packages/server/src/lib/index-html.ts`), so the build does not affect it.
- The dev server started, and `trusted-types-dev-plugin.ts` still added its
  meta tag.

### Other builds

| Build | Result on Vite 8 |
|---|---|
| Electron main, Forge 8.0.1 | fails: `mainBundleGuard` finds `require` in the Rolldown runtime |
| Electron main, Forge 8.1.2 | passes with today's config; Forge now builds it as a Node target |
| Electron preloads, both Forge versions | pass; names stay `preload.js`, `preload-main.js` |
| welcome | passes; pages grow 1.5-2%, over their blocking ceilings |
| team-app, shell | pass, slightly smaller |
| Plugin client preset | all 1,427 tests of `dashboard-plugin-runtime` pass |

`mainBundleGuard` needs no edit: a fixture with a leftover `require` of a
missing module still failed, because Rolldown lists it in `chunk.imports`.
On a Node target, a bundled `require` of a Node module or `electron` goes
through `createRequire`. A packaged run must prove that (task 5.2).

Without a Node target the guard does fail *(small build)*. Forge sets the
target, but `tests/e2e-electron/electron-lifecycle.ts:294` runs `vite build`
directly for `PW_ELECTRON_DEV=1`.

### Tests

| Scope on Vitest 5, jsdom 31, Vite 8 | Result |
|---|---|
| client (jsdom and node projects) | 15,044 pass; 2 fail; 1 error outside a test |
| shared | 5,436 pass; 1 fails only because the copy had no git remote |
| dashboard-plugin-runtime, client-utils, app-kit | all pass |
| scripts: selection, rerun, stress, report and lane tests | 450 pass, 13 fail |
| welcome | 4 fail: 3 page ceilings, 1 Tailwind source list |
| mockup-loop mock-site tests | 2 fail: Vite's dev-server lock |

client-utils, app-kit and dashboard-plugin-runtime were also started on
Vite 6.4.6 with Vitest 5 and jsdom 31. client-utils passed; the other two did
not finish in the time limit.

**Not verified:** the server, extension and most plugin test projects, a
packaged Electron app, WebKit and Firefox, Windows and Linux.

### Breaking changes that reach this repo

- Vitest: `clearMocks` is on by default; `--exclude` reaches every project; an
  explicit `root` wins over the config's root; `resolveConfig` returns the Vite
  config (`scripts/__tests__/test-report-switch.test.mjs:19`).
- Vite 7: `optimizeDeps.entries` are always globs
  (`packages/mockup-loop/src/mock-site/plugin.mjs:193` passes plain paths).
- Vite 8: `commonjsOptions` is ignored (`packages/electron/vite.main.config.ts:36`).
  `inlineDynamicImports`, `esbuild` and `rollupOptions` are deprecated.
- Vite 8.4: a second `dev`, `preview` or `build` for the same root, config and
  mode is refused, unless `--bypass-lock` is passed.
- plugin-react 5: `react` and `react-dom` are no longer deduplicated
  automatically. The client and shell configs do not list them.
- Vite 8: a `require` of an external module stays a `require` *(small build)*.
  In the plugin client preset every host module is external, so a bundled
  CommonJS package that requires `react` builds without an error and throws in
  the browser. Rollup turned it into an import. No existing test covers this.
- Vite 8: a CSS parse error now stops the build instead of printing a warning
  *(small build)*. The `Unexpected token` text is the same.
- jsdom 31: percentages are rounded (`ContextBreakdownPopover.test.ts:49`).

Checked and unchanged: the JSON report still marks a test that passed on retry
as `passed` with its `failureMessages` *(small build)*. The Vite lock applies
only to the command line, not to `build()` and `createServer()`. The `runner`
config loader of plugin scaffolds still works, but Vite 9 will remove it.

Checked and not used here: `test.sequential`, nested `vi.mock`,
`toThrow("")`, `VITEST_POOL_ID`, the removed `vitest/*` entry points, Vitest
browser mode, `plugin-react` Babel options, object-form `manualChunks`. The
Vitest JSON reports keep their paths, because the configs set `outputFile`.

### Baseline (task 1.1)

Measured on `e412fb0bd`, the commit this branch starts from: Node 26.13.1,
macOS arm64, 18 cores, machine shared with other work (load 6-9, memory
pressure 2).

| | Vite 6.4.6, Vitest 4.1.12 |
|---|---|
| Client build | 20.71 s |
| JavaScript on the first page (gzip) | 1,149,959 bytes in 8 files |
| `npm test` wall time | 2,928 s, parallel phase only |
| Test files, parallel phase | 4,860 |
| Test files, real-process phase | 27 |

The parallel phase had 5 failures, so `npm test` never started the
real-process phase. Four pass alone (`deepen-glossary-skills`,
`role-bindings-watcher`, `git-floor`, `git-scope`). The fifth,
`music-production` `pytest-quick-tier`, fails because the local Python venv has
no `librosa`.

### Results (tasks 4.9, 6.5)

Same machine as the baseline, commit after the review fixes.

| | Vite 6, Vitest 4 | Vite 8, Vitest 5 |
|---|---|---|
| Client build | 20.71 s | 1.2-2.4 s |
| JavaScript on the first page (gzip) | 1,149,959 bytes in 8 files | 1,130,677 bytes in 7 files |
| Everything the landing page downloads | 1,190,119 bytes | 1,167,861 bytes |
| `npm test`, parallel phase, clean temp directory | 1,103 s | 1,048 s |

- The first baseline (2,928 s) was slowed by a temp directory with 475,000
  entries; both numbers above use an empty one.
- `boot-check.mjs --browser webkit` exits 0: all three cases pass.
- With `includeDependenciesRecursively: false`, which left the page blank in the
  spike, the boot check exits 1 with `n is not a function`.

### Verification exceptions (owner decision 2026-12-29)

Two checks are red on `develop` too, so they cannot pass here:

- **Browser E2E (task 6.2).** `develop` (`e412fb0bd`) fails 328 tests, many with
  `local_proof_required`. In CI, 296 failures of this branch also fail there, 28
  pass on retry, and 150 have no result on `develop`, because its harness crashed
  in those shards. Those files were run on both trees on one machine: 120
  failures and 76 passes each. `role-aware-model-refs` is flaky on both.
- **`qa/tests/15-omit-dev-build.sh` (task 6.4).** The `prepare` script of
  `openspec-pipeline` needs `typescript-7`, a dev dependency, so all three arms
  stop before the client build. Without install scripts, the client builds after
  `npm install --omit=dev` and after `pnpm install --prod`.

## Goals / Non-Goals

**Goals**
- The first page loads no more than today.
- Test selection, the slow tier, the PR rerun and the stress job from
  `prevent-flaky-tests` keep covering the same files.
- A build that shows a blank page cannot be merged.

**Non-Goals**
- `packages/pi-forms-bpmn/.pi/skills/openforms-mui/tools`: a separate npm
  project with its own lockfile, not part of the workspace.
- `packages/docs-site/capture/fixtures/sample-git-src`: a screenshot fixture.
- Plain `npm run dev`. In the spike it stopped while loading the config on
  Vite 6 and on Vite 8. Starting through `scripts/vite-build.mjs` works.

## Decisions

### D1 — One change; test tools first, then Vite (owner decision 2026-12-27)

- **Choice:** two commits. The first moves `vitest`, coverage, `jest-dom` and
  `jsdom` on Vite 6.4.6. The second moves Vite and plugin-react.
- `vitest` and `@vitest/coverage-v8` get the same exact version in the root
  manifest, because coverage accepts only its own version. Packages use `^5.1.2`.
- **Rejected:** two changes. The first half has little risk, and both halves
  edit the same manifests and lockfile.

### D2 (durable) — Ordered `codeSplitting` groups

- **Choice:** groups in priority order. A group also takes the dependencies of
  its members, so no two chunks depend on each other.

| Priority | Group | Members |
|---|---|---|
| 40 | `react-vendor` | react, react-dom, scheduler, `vite/preload-helper` |
| 30 | `markdown`, `jsdiff`, `util` | the packages listed today |
| 25 | `runtime` | `packages/dashboard-plugin-runtime/src`, `packages/app-kit/src` |
| 20 | `app` | tag `$initial`, without `src/main.tsx` and `src/host-shims/` |
| 10 | `diff`, `xterm`, `katex`, `monaco` | the packages listed today |

- The rule: everything the first page needs is taken before any lazy library.
  A new lazy library gets priority 10.
- `dnd` needs no group; `app` takes it. `runtime` keeps the entry chunk under
  its cap of 630 KiB (645,120 bytes). Task 3.3 measured 630,044 bytes for the
  entry chunk and 1,130,690 bytes for the whole first page.
- No `app-*.js` file is emitted. The entry sources are excluded from the group,
  so Rolldown folds it into the entry chunk `index`, which the cap measures.
- The total JavaScript of the first page gets a cap too: the size measured in
  task 1.1. The entry cap alone does not see a library that moves into another
  first-page chunk.
- Paths are compared with forward slashes, so Windows behaves the same.
- **Rejected:**
  - keep `manualChunks`: deprecated, and it causes the regression;
  - `includeDependenciesRecursively: false`: blank page;
  - the same with `strictExecutionOrder`: 11% larger first page.

- **Known limits** (adversarial review, task 6.6; none occurs in today's build):
  - Two modules of one package land in one chunk, so code between their imports
    runs later than in the source. This is normal for chunk groups; packages with
    import-time side effects do not belong in a group.
  - A new library that is imported through a package of a higher group, such as
    `wouter`, is taken by that group and becomes eager. Only the first-page cap
    sees that, and only above its headroom of 19 kB. Check the landing graph
    when you add a lazy library.
  - `chunk-graph.test.ts` does not follow imports between `assets/` and `host/`.
    A one-time check of both directories found no cycle.

### D3 (durable) — Check the built client in a browser

- **Choice:** `packages/client/scripts/boot-check.mjs` serves `dist/` on a free
  loopback port, answers `/api` and `/ws` with 404, and runs the spec
  scenarios. The policy and the import map come from `registerCsp` and
  `createIndexHtmlSender` in the server, not from copies. The script loads
  that TypeScript through `tsx`, like `vite-build.mjs`.
- It runs in the `ci` job of `ci.yml`, right after the build. That job must not
  install Chromium today (`ci-affected-selection-contract.test.ts:140`). The
  contract changes to: one install, only for this check.
- Its failure cases are a unit test on small broken builds. That test skips
  without Chromium, because the release job in `publish.yml` runs the full
  suite without a browser. The `ci.yml` step itself never skips.
- `--browser webkit` runs the same check on WebKit.
- **Rejected:** rely on the Playwright suite. On pull requests it is opt-in
  and does not block.

### D4 — Chunk cycles are tested on the built files

A test next to the existing chunk guards follows static imports in
`dist/assets` and fails on a cycle. The "Circular chunk" grep leaves `ci.yml`.

### D5 — Electron: rely on Forge 8.1.2

- **Choice:** set `@electron-forge/plugin-vite` to `^8.1.2` and remove the
  ignored `commonjsOptions`. In the main config, rename `rollupOptions` to
  `rolldownOptions` and set `platform: "node"`, so that a build without Forge
  passes too. The preload configs keep `rollupOptions`, which is what the spike
  and `forge-config-windows-version.test.ts` check.
- **Rejected:** `esmExternalRequirePlugin`. Forge adds its own `external`
  list, which switches the plugin off.

### D6 — Mock site passes `--bypass-lock`

- `mockup-site-environment` requires that two sites of one project can run at
  once. The mock site already has its own start lock.
- **Choice:** add the flag, like `--base`, when the project's Vite is 8.4 or
  later. Older versions reject unknown flags.
- The `vite` peer range becomes the blocker's range without 8.0-8.3. The
  LAN version check follows it. `vite` also becomes a devDependency: pnpm
  otherwise kept a nested 6.4.3, and the tests ran on that.

### D7 — The plugin preset supports Vite 8 only (owner decision 2026-12-27)

- **Choice:** the `vite` peer of `dashboard-plugin-runtime` becomes `^8.4.0`,
  and new scaffolds get matching versions. Built plugin bundles are plain ES
  modules and keep working.
- The preset passes the host modules to Vite's `esmExternalRequirePlugin`
  instead of the `external` option. The plugin turns a `require` of them into an
  import. It must replace the option: with both set, the `require` stays
  *(small build)*.
- The scaffold's `augment` mode keeps an author's own `vite` version, as today.
  With Vite 6, `npm install` then stops with `ERESOLVE` and names both versions
  *(small install)*; pnpm may only warn. The printed next steps therefore name
  the version the build needs.
- **Rejected:** raising or refusing the author's version in `augment`. The
  scaffold leaves an author's versions alone, and npm already reports the
  conflict.
- **Rejected:** `^6.4.6 || ^8.4.0`. We would have to test the preset on both
  versions and keep the deprecated option names.

### D8 — Keep the new `clearMocks` default

The client needed no edits for it. If a project fails only because of it, fix
the test. Do not switch it off globally.

### D10 — jsdom stays on 31.2 until Vitest supports 31.3 (found in task 2.10)

- jsdom 31.3.0 renamed an internal file (`generated/idl/utils.js`) that Vitest
  5.1.2, the latest release, reads to turn a jsdom `Blob` into a Node one.
  `URL.createObjectURL(blob)` then throws in every jsdom test; `FormData` and
  `Request` bodies with a `Blob` take the same path.
- **Choice:** `jsdom` is `~31.2.0`, the last version with that file. Raise it
  when a Vitest release reads the new one.
- A pnpm override (`vitest>jsdom`) gives the same version to packages that do
  not declare jsdom; as Vitest's optional peer they would get the newest one.
- **Rejected:** mocking `createObjectURL` in the one test that failed. The
  other uses would stay broken.
- Two more Vitest 5 changes reached the repo: the console reporter for agent
  sessions is now `minimal` (`vitest.report.ts`), and `clearMocks` broke one
  test that counted calls made in `beforeAll` (`alias-provider`).

### D11 (durable) — Default imports of CommonJS packages (found in task 6.2)

- Vite 8 follows Node's rule: in a `"type": "module"` package, the default
  import of a CommonJS file is the whole `module.exports`. Vite 6 returned its
  `default` property when `__esModule` was set.
- Ten files had `import Icon from "@mdi/react"`. In the built client React got
  an object and crashed the shell (error #130) as soon as a queued prompt, the
  Plugins page, a workspace header or a grammar panel appeared.
- Type checks, 75,000 unit tests and the boot check all passed: Vitest applies
  its own interop, and none of these parts is on the first page. The browser
  suite found it.
- **Choice:** use the named import `{ Icon }`, which works under both rules. A
  Biome rule (`noRestrictedImports`) now rejects the default import.
- Every other CommonJS default import in the built client was checked: `dayjs`,
  its plugins, `fastdom` and `qrcode` do not set `__esModule`, so nothing
  changes for them.
- **Rejected:** `legacy.inconsistentCjsInterop`. It hides the problem and is
  meant to go away.

### D12 — The JSON test report goes through a file (found in task 6.2)

Vitest 5 no longer prints the JSON report; it writes `.vitest/json/output.json`
unless `outputFile` is set. Two helpers read it from the output and now use
`scripts/__tests__/helpers/vitest-json.mjs`.

### D13 — The smoke test forces its tarball upgrade (found in task 6.2)

- `_smoke.yml` installs 85 tarballs as direct dependencies over release 0.9.0.
  npm then checks the new `vite ^8.4.0` peer of `dashboard-plugin-runtime`
  against old packages it has not replaced yet, and stops with `ERESOLVE`.
- What users run was tested against a local registry with these tarballs:
  upgrading `pi-agent-dashboard`, alone or with `pi-dashboard-server`, from
  0.9.0 and 0.12.1, locally and globally. All succeed.
- **Choice:** `npm install --force` in that one step. The result has one copy
  of the runtime, Vite 8.4.6 and no invalid dependency.
- **Rejected:** an optional peer. npm reports the same conflict.

### D9 — Welcome page size (owner decision 2026-12-27)

- The spike sizes are over the blocking ceilings by 0.4-0.9%:

| Page | Spike (bytes) | Ceiling |
|---|---|---|
| en | 1,205,076 | 1,200,000 |
| hu | 1,553,910 | 1,540,000 |
| zh-CN | 1,506,399 | 1,500,000 |

- **Choice:** remove modules that Rolldown now keeps, using
  `packages/welcome/scripts/analyze-bundle.mjs`. The failing source-list test
  names one: `editor-pane/viewer-kinds.ts`.
- `bundle-budget.mjs:14` forbids raising a ceiling to make a build pass. If a
  page is still over after that, stop and ask the owner with the measured
  sizes. An approved ceiling is the measured size plus 1%, with the reason in
  that file.
- **Rejected:** approving a higher ceiling now, or ruling one out in advance.
- **Result (task 5.3):** the blocker had raised the ceilings by then (owner
  decision, react-dom 19.3). `viewer-kinds.ts` no longer enters the pages, and
  every page is under its ceiling. No ceiling was changed.

| Page | Vite 6 (bytes) | Vite 8 (bytes) | Ceiling |
|---|---|---|---|
| en | 1,211,125 | 1,233,964 | 1,260,000 |
| hu | 1,560,011 | 1,582,763 | 1,622,000 |
| zh-CN | 1,512,500 | 1,535,252 | 1,573,000 |

## Risks / Trade-offs

- [Different code from a new minifier and chunk order breaks a rare path] →
  boot check, the full Playwright suite on the branch, a WebKit run.
- [A published plugin fails only in the browser] → a build test with a CommonJS
  package that requires `react`, run in Node without a `require` function.
- [Test projects the spike did not run fail] → the first commit is done only
  when the full suite is green. The client had 2 failures in 15,050 tests.
- [Vitest 5 fails tests that Vitest 4 let pass, for example unawaited
  assertions or late timers] → fix the cause. An error outside a test also
  blocks the PR rerun.
- [Test selection silently loses files] → compare the selected test files
  before and after, per phase.
- [The full suite gets slower] → compare with task 1.1, measured on the
  commit this branch starts from.
- [A later Rolldown minor changes chunking] → the chunk tests and the boot
  check run on every pull request.

## Migration Plan

1. Land the blocker, then this change as one pull request.
2. Developers run `pnpm install`, then a full rebuild and a server restart.
   Vite refills its own cache.
3. External plugin authors move to Vite 8 when they update
   `dashboard-plugin-runtime`. If they pass extra `vite` options to the preset,
   they rename `rollupOptions` and `esbuild` to `rolldownOptions` and `oxc`. The
   changelog says so.

**Compatibility:** no stored data or protocol changes. The host module names
under `/host/` and their exports are the same. Two package changes are visible
to others: the peer range of the plugin preset (D7), and three flow-graph
exports that leave the flows plugin's client index.

**Rollback:** revert the pull request and rebuild the client. If only Vite is
at fault, restore Vite 6.4.6, plugin-react 4.7 and the old build configs.
Vitest 5 and jsdom 31 can stay, because they accept Vite 6.4.

## Seams under test

- Chunk tests on `dist/` (`mdi-chunk-size`, `lazy-feature-preload`,
  `monaco-chunk-size`, `markdown-chunk-size`, `eml-bundle-exclusion`): catch a
  lazy library on the first page. Miss a wrong load order. They pass when
  `dist/` is missing, so CI asserts that it exists.
- First-page total in `mdi-chunk-size.test.ts` (new case): catches growth in
  any first-page chunk.
- Chunk-cycle and one-React test on `dist/` (new, `chunk-graph.test.ts`):
  catches chunks that import each other and a second React copy. It counts a text
  that only React's core file has, so two copies in one chunk are found too.
  (`react.transitional.element` is also in `react-dom` and the JSX runtime.)
- `boot-check.mjs` (new): catches a blank page, broken host modules and policy
  violations. Misses behaviour behind the API. Its exit code and message are
  tested with small broken builds. The `stress` job has no Chromium and skips
  four of these five cases, so task 6.3 stresses them locally.
- `ci-affected-selection-contract.test.ts`: catches a boot check that is
  removed, made optional, or runs before the build.
- `buildDashboardClient` on fixtures (`vite-plugin.test.ts`): catches a leftover
  `require` in a plugin bundle by importing the bundle in a child Node process
  that can resolve React.
- `render()` and `nextSteps()` of the plugin scaffold: catch generated versions
  that do not fit the preset's peer range, and a missing hint about it.
- A child Vitest run on a one-file fixture (exemplar
  `vitest-outside-errors.test.mjs`): catches a changed retry record.
- `buildTestIndex` in `scripts/test-selection/graph.mjs`: catches lost test
  files in either phase.
- `check-slow-tier-lane.mjs`: catches a slow-tier exclusion that hits another
  project.
- `test-report-switch.test.mjs`: catches changed reporters, report paths and
  retries.
- `mainBundleGuard` through a real build with `vite.main.config.ts`, without
  Forge: catches leftover `require` calls. Misses runtime errors in the packaged
  app; the launch checks of `ci-electron.yml` cover those.
- Mock-site server tests: catch a refused second site. The fake launcher's
  argument log shows which flags each Vite version gets. The optimizer's
  `_metadata.json` shows whether the mock files were scanned.

## Spec check

The collateral scan's candidates outside `client-build-config` share only file
names with this change. Read and unaffected: the build-file lint override
(`code-quality-loop`), client build dependencies (`git-install-omit-dev-build`),
one `--exclude` per slow-tier entry (`parallel-test-execution`), the loader rule
for server code (`native-ts-loader`; only build configs change here), the proxy
port and `publicDir` settings, the main-bundle
rules (`electron-build-pipeline`), lazy claim chunks (`dashboard-plugin-loader`).
The "Route-only views" requirement still says the build prints no
`Circular chunk` warning. That stays true; the chunk-cycle test now proves it.

## Open Questions

None. The owner confirmed D1, D7 and D9 on 2026-12-27.
