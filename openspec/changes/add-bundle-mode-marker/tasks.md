# Tasks

Tests first: each group writes the failing tests (row ids from `test-plan.md`), verifies they fail, then implements. Electron tests run under the electron vitest (`cd packages/electron && npm test -- <file>`, script sets `HOME`); shared tests under root vitest, always prefixed `HOME=$(mktemp -d)` (the shared `setup-home.ts` globalSetup aborts under the real home). Root CI reaches electron tests only through the `electron-build-contract` allowlist (task 5.5).

## 1. Manifest schema (`packages/shared/src/runtime-overlay/`)

- [ ] 1.1 Tests first (BM1, BM2): extend `packages/shared/src/__tests__/runtime-compat.test.ts` — `installMode:"source-only"` + `bundledAt` accepted and round-tripped by `writeRuntimeManifest`/`readRuntimeManifest`; non-string/empty `bundledAt`, `lockVersion` with `source-only`, unknown `installMode` rejected (parse → `null`, write throws). Verify they fail.
- [ ] 1.2 `manifest.mjs`: add `"source-only"` to `INSTALL_MODES` (`:17`); add `bundledAt` to `OPTIONAL_KEYS` (`:19`) with a non-empty-string check; update the provenance doc comment (`:26-31`). `lockVersion` rule unchanged.
- [ ] 1.3 `manifest.d.mts`: `RuntimeInstallMode = "release-lock" | "floating" | "source-only"`; add `bundledAt?: string` to `RuntimeManifest`; fix the `installMode` doc comment ("absent in source-only bundles" → source-only value). BM1/BM2 green.

## 2. Build stamp (`packages/electron/scripts/bundle-server.mjs`)

- [ ] 2.1 Tests first (BM3, BM4): new `packages/electron/src/__tests__/bundle-mode-marker-static.test.ts` (textual, style of `bundle-layout-static.test.ts`) asserting the BM3/BM4 markers and ordering. Verify they fail.
- [ ] 2.2 Add `const BUNDLED_AT = new Date().toISOString();` beside `SOURCE_ONLY` (`:90`).
- [ ] 2.3 In the `if (SOURCE_ONLY)` branch (`:357`), set `installMode = "source-only";` immediately before `stampRuntimeManifest();`.
- [ ] 2.4 In `stampRuntimeManifest()` (`:807`), always pass `bundledAt: BUNDLED_AT`; update its JSDoc (`installMode`/`bundledAt`). Leave the full-path `stampRuntimeManifest()` (`:717`) → `.bundle-stamp` ordering untouched. BM3/BM4 green.

## 3. Docker restamp

- [ ] 3.1 Tests first (BM5, BM6, BM22): new `packages/electron/src/__tests__/restamp-installed-manifest.test.ts` (tmp dirs; import from `../../scripts/lib/restamp-installed-manifest.mjs`, like `prune-bundle.test.ts`). BM6 includes the incomplete-tree fixtures (no server `cli.ts`, no/invalid pi `package.json`) and asserts the manifest bytes are unchanged; BM22 runs the real file via `spawnSync(process.execPath, [scriptPath, dir])` on a valid tree and on a malformed manifest and asserts exit status + manifest. Verify they fail.
- [ ] 3.2 New `packages/electron/scripts/lib/restamp-installed-manifest.mjs`: export `restampInstalledManifest(serverDir)` per design D3 (shared manifest module imported by relative path like `bundle-server.mjs:49`; before any write: manifest `installMode === "source-only"`, canonical `node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` exists, `node_modules/@earendil-works/pi-coding-agent/package.json` has a non-empty `version` — else throw naming the reason; then write `{...m, installMode: "floating", piVersion}` via `writeRuntimeManifest`) and `main(argv)` returning an exit code (prints the error to stderr, returns 1); call `process.exit(main(process.argv.slice(2)))` when invoked directly. BM5/BM6/BM22 green.
- [ ] 3.3 Test first (BM7): add the docker-make ordering assertion to `bundle-mode-marker-static.test.ts`. Verify it fails.
- [ ] 3.4 `packages/electron/scripts/docker-make.sh`: after `node "/build/$ELECTRON_DIR/scripts/lib/prune-bundle.mjs" --finalize .` (`:124`), add `node "/build/$ELECTRON_DIR/scripts/lib/restamp-installed-manifest.mjs" .` with a one-line comment (`See change: add-bundle-mode-marker`). BM7 green.

## 4. Resolver (`packages/electron/src/lib/launch-source.ts`)

- [ ] 4.1 Tests first (BM8–BM13): new `packages/electron/src/lib/__tests__/launch-source-source-only.test.ts` using `makeProbes`-style stubs with a `readRuntimeManifest` spy (paths built with `path.join`, BM12 covers attach/bundled/localLink/overlay); BM13 uses a real tmp manifest and no manifest stub. Verify they fail.
- [ ] 4.2 Add `readRuntimeManifest(root: string): RuntimeManifest | null` to `LaunchSourceProbes` (`:143`); default in `buildProbes` (`:246`) = shared `readRuntimeManifest` from `@blackbelt-technology/pi-dashboard-shared/runtime-overlay/manifest.mjs` (same import as `runtime-overlay-main.ts:20`).
- [ ] 4.3 Add `export class SourceOnlyBundleError extends BundledServerMissingError` after `BundledServerMissingError` (`:102`): ctor `(cliPath, bundledAt: string | null)`, own message per design D5, `name = "SourceOnlyBundleError"`.
- [ ] 4.4 Add private `bundledFailure(opts, probes): SourceOnlyBundleError | null` (skip when `!opts.resourcesPath`; read `<resourcesPath>/server`; source-only → error with `bundledAt ?? null`). Use it at chain exhaustion (`:380`) and, for `preferOverride === "bundled"` only, before `PinnedSourceUnavailableError` (`:369`). `probeBundled` unchanged. Update the `selectLaunchSource` JSDoc. BM8–BM13 green.
- [ ] 4.5 Test (BM14): add the `SourceOnlyBundleError` case to `packages/electron/src/lib/__tests__/expected-runtime.test.ts`; confirm `resolveExpectedRuntime` (`runtime-overlay-main.ts:170`) needs no change.

## 5. Dialog

- [ ] 5.1 Tests first (BM15, BM16): new `packages/electron/src/__tests__/source-only-dialog.test.ts` (stubbed `showMessageBox`/`openExternal`, like `update-dialogs.test.ts`). Verify they fail.
- [ ] 5.2 New `packages/electron/src/lib/source-only-dialog.ts`: `showSourceOnlyBundleDialog(err, deps)` per design D6 (`detail`: rebuild without `--source-only` or download a release; no CI-dispatch instruction), importing `RELEASES_URL` from `./update-dialogs.js`. BM15/BM16 green.
- [ ] 5.3 Test first (BM17): add the `main.ts` arm-ordering assertion to `bundle-mode-marker-static.test.ts`. Verify it fails.
- [ ] 5.4 `packages/electron/src/main.ts`: import `SourceOnlyBundleError` (beside `BundledServerMissingError`, `:105`) and `showSourceOnlyBundleDialog`; add the arm before `:937`: `closeSplash()`, `await showSourceOnlyBundleDialog(err, { showMessageBox: (o) => dialog.showMessageBox(o), openExternal: safeOpenExternal })`, `app.quit()`, `return`. BM17 green.
- [ ] 5.5 `packages/electron/vitest.build-contract.config.ts`: add `src/__tests__/bundle-mode-marker-static.test.ts`, `src/__tests__/restamp-installed-manifest.test.ts`, `src/__tests__/source-only-dialog.test.ts` and `src/lib/__tests__/launch-source-source-only.test.ts` to `include` with a `See change: add-bundle-mode-marker (BM3–BM13, BM15–BM17, BM22)` comment (precedents: `prune-bundle`, `bundle-layout-static`, `docker-make-windows-bundle`, `launch-source`, `update-dialogs`). Verify with `set -o pipefail; HOME=$(mktemp -d) npx vitest run --project electron-build-contract 2>&1 | tee /tmp/bm-contract.log` (new files listed, green).

## 6. Per-file records (main agent edits `packages/**/AGENTS.md` directly; no `docs/` prose)

- [ ] 6.1 `packages/shared/src/runtime-overlay/AGENTS.md`: `manifest.d.mts` / `manifest.mjs` rows — `installMode` adds `source-only`, `bundledAt?`. `See change: add-bundle-mode-marker`.
- [ ] 6.2 `packages/electron/AGENTS.md`: `scripts/bundle-server.mjs` row (source-only `installMode`, `bundledAt`), `scripts/docker-make.sh` row (restamp step), new `scripts/lib/restamp-installed-manifest.mjs` row (path-alphabetical; tree preconditions, exit 1 on failure), `vitest.build-contract.config.ts` row (new allowlisted files).
- [ ] 6.3 `packages/electron/src/lib/AGENTS.md` (`launch-source.ts` summary, new `source-only-dialog.ts` row) and `packages/electron/src/lib/launch-source.ts.AGENTS.md` (`readRuntimeManifest` probe, `SourceOnlyBundleError`, pinned-bundled rule).
- [ ] 6.4 `packages/electron/src/AGENTS.md`: `main.ts` row (Source-Only Build arm); add a pointer line to the new `__tests__/AGENTS.md` leaf index.
- [ ] 6.5 Scaffold leaf indexes (none exist today): `packages/electron/src/__tests__/AGENTS.md` with rows for `bundle-mode-marker-static.test.ts`, `restamp-installed-manifest.test.ts`, `source-only-dialog.test.ts`; `packages/electron/src/lib/__tests__/AGENTS.md` with rows for `launch-source-source-only.test.ts` and `expected-runtime.test.ts` (BM14 case); add a pointer line in `packages/electron/src/lib/AGENTS.md`. Each row: purpose, BM ids, `See change: add-bundle-mode-marker`. Root `AGENTS.md` untouched.
- [ ] 6.6 No `docs/architecture.md` change (defence-in-depth refinement; architecture unchanged).

## 7. Validation

- [ ] 7.1 BM18: `set -o pipefail; HOME=$(mktemp -d) npx vitest run packages/shared/src/__tests__/runtime-compat.test.ts 2>&1 | tee /tmp/bm-shared.log` and `set -o pipefail; (cd packages/electron && npm test -- src/lib/__tests__/launch-source.test.ts src/lib/__tests__/launch-source-heap.test.ts src/lib/__tests__/launch-source-logging.test.ts src/lib/__tests__/launch-source-shared-primitive.test.ts src/lib/__tests__/expected-runtime.test.ts src/__tests__/update-dialogs.test.ts src/__tests__/prune-bundle.test.ts src/__tests__/bundle-layout-static.test.ts src/__tests__/docker-make-windows-bundle.test.ts) 2>&1 | tee /tmp/bm-electron.log`; both exit 0 (pipefail keeps the vitest status through `tee`).
- [ ] 7.2 `npm run lint` (root `tsc7 --noEmit`, includes `packages/*/src`) clean; `npm run quality:changed` clean.
- [ ] 7.3 Manual BM19: `npm run electron:bundle-server:source-only`, `npm run package --workspace=@blackbelt-technology/pi-dashboard-electron`; launch the `.app` (no server, no overlay), then again with `DASHBOARD_PREFER_SOURCE=bundled` → same dialog, Releases page, quit.
- [ ] 7.4 Manual BM20 (`npm run electron:build -- --linux` and `-- --windows` → manifest `floating` + `piVersion` in the Linux artefact and the Windows ZIP; AppImage launches) and BM21 (normal local build launches; manifest `floating` + `bundledAt`).
- [ ] 7.5 `npx openspec validate add-bundle-mode-marker --strict` green.
