# Mark source-only bundles in the runtime manifest + surface an honest launch error

## Why

`bundle-server.mjs --source-only` copies the server sources but skips the dependency install. An Electron app packaged from such a bundle cannot start its own server (it only works by attaching to a running server, or through a linked checkout or staged overlay). When none of those is available, `selectLaunchSource()` (`packages/electron/src/lib/launch-source.ts:380`) throws `BundledServerMissingError` ("…The installation may be corrupted; reinstall the application.") and `main.ts:973` shows "PI Dashboard — Bundled Server Missing / Reinstall". For a source-only build that message is wrong: nothing is corrupted, reinstalling the same artefact changes nothing.

CI no longer ships such artefacts (`fix-ci-electron-runnable-bundles`, archived 2026-05-26: `ci-electron.yml`, `nightly.yml`, `publish.yml` pass `source_only_bundle: false`; `assert-runnable-bundle.mjs` gates the build). The remaining exposure is local/manual packaging after `npm run electron:bundle-server:source-only`, and a caller of the reusable `_electron-build.yml` (`workflow_call` only, `:19`) passing `source_only_bundle: true`. No in-repo caller does: `ci-electron.yml` exposes only the `legs` dispatch input (`:21-23`) and hardcodes `source_only_bundle: false` (`:124`).

The bundle already carries a build-time identity file: `resources/server/runtime-manifest.json`, stamped by `stampRuntimeManifest()` in BOTH bundle paths (source-only before `process.exit(0)`, full path at the end), with optional `installMode: "release-lock" | "floating"`. Source-only bundles simply omit `installMode`. Recording `"source-only"` there gives the runtime a precise cause without a second marker file.

## What Changes

- **Manifest schema** (`packages/shared/src/runtime-overlay/manifest.mjs` + `manifest.d.mts`): `installMode` gains the value `"source-only"`; new optional string field `bundledAt` (ISO-8601). `lockVersion` stays valid only with `release-lock`.
- **Build stamp** (`packages/electron/scripts/bundle-server.mjs`): capture `bundledAt` once at run start; set `installMode = "source-only"` in the `SOURCE_ONLY` branch before `stampRuntimeManifest()`; `stampRuntimeManifest()` always writes `bundledAt`. Full-path ordering unchanged (manifest stamp, then `.bundle-stamp`).
- **Docker cross-build restamp** (`packages/electron/scripts/docker-make.sh`): it runs `bundle-server.mjs --source-only` (`:82`) and then installs inside the container (`:93`). The install is `npm install … | tail -5 || true`, so its failure is masked. A new helper `packages/electron/scripts/lib/restamp-installed-manifest.mjs` runs after `prune-bundle.mjs --finalize` (`:124`), first runs a minimum launchability check on the finalized tree (canonical server entry `node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` present, installed pi `package.json` version readable), then rewrites the manifest to `installMode: "floating"` (setting `piVersion`, keeping `bundledAt`), so runnable Docker builds are not marked source-only. An incomplete tree fails the Docker build without touching the manifest; the npm exit policy for usable trees is unchanged.
- **Runtime** (`launch-source.ts`): new injectable probe `LaunchSourceProbes.readRuntimeManifest` (default: the shared reader). Only on the failure path — the chain `devMonorepo → localLink → overlay → bundled` is exhausted, or `DASHBOARD_PREFER_SOURCE=bundled` is pinned and the bundled probe fails — the resolver reads `<resourcesPath>/server/runtime-manifest.json`; `installMode === "source-only"` → throw new `SourceOnlyBundleError` (subclass of `BundledServerMissingError`, carries `bundledAt`). Otherwise behaviour is unchanged. `probeBundled()` stays `existsSync`-only.
- **Dialog**: new deps-injected helper `packages/electron/src/lib/source-only-dialog.ts` (`showSourceOnlyBundleDialog`) titled "PI Dashboard — Source-Only Build" with a short headline as `message` and "Open Releases Page" / "Close"; `detail` names the cause, the fix (download a release, or rebuild without `--source-only`), the Releases URL and the bundle time; the first button opens the existing `RELEASES_URL` (`packages/electron/src/lib/update-dialogs.ts:12`). `main.ts` adds a `SourceOnlyBundleError` arm before the `BundledServerMissingError` arm (`:973`), logging the error to `server.log`, wiring `dialog.showMessageBox` + a new awaitable `openExternalAndWait` (the body of `safeOpenExternal`, `main.ts:445`, which stays as its fire-and-forget wrapper), then `app.quit()`. The browser hand-off settles before the app quits.
- Mockup: mockups/2026-12-25-source-only-dialog (in this change) — accepted: option B (short headline).
- **Dropped from the earlier draft**: `.bundle-mode.json`, `packages/shared/src/bundle-mode-stamp.ts`, `BundleModeStamp`, `npmInstallSucceeded`, `bundleScriptCommit`, `SOURCE_ONLY_RELEASES_URL` (wrong org casing; duplicate of `RELEASES_URL`), raw `shell.openExternal`, `docs/file-index-electron.md` (gone).

## Capabilities

### Modified Capabilities

- `electron-launch-source`: MODIFIED "Discriminated launch-source resolution" (source-only bundle → `SourceOnlyBundleError`, incl. pinned `bundled`); ADDED "Source-only bundle launch dialog".
- `electron-build-pipeline`: ADDED "Bundle install mode recorded in the runtime manifest" (every successful bundle run, verified Docker restamp).

## Impact

- **Code**: ~60–80 LOC across `manifest.mjs`/`.d.mts`, `bundle-server.mjs`, `docker-make.sh`, new `scripts/lib/restamp-installed-manifest.mjs`, `launch-source.ts`, new `source-only-dialog.ts`, `main.ts`; tests in `packages/shared/src/__tests__/` (root vitest) and `packages/electron/src/**/__tests__/` (electron vitest; the new pure/static tests are also added to the root CI allowlist `packages/electron/vitest.build-contract.config.ts`). No new dependencies. Developer docs: `docs/electron-immutable-bundle.md` manifest field list (`:80-83`), `docs/electron-bootstrap-flow.md` resolver errors (`:52`, `:64`, `:190`).
- **Runnable bundles**: no behaviour change; the manifest is read only on the failure path. Release/nightly bundles keep `installMode: "release-lock"` + `lockVersion` (`assert-release-lock-bundle.mjs` unaffected).
- **Compatibility**: bundle and shell ship together, so widening the manifest schema cannot reach an older parser via the bundle. Overlays (`runtime-stager.ts`) never write `installMode`/`bundledAt`. Bundles built before this change have no `"source-only"` value → `BundledServerMissingError` as today.
- **Rollback**: revert the change; a leftover `"source-only"` manifest exists only in locally built artefacts and makes an older parser return `null` for that bundle, which is already the failure path.
- Docs: none - (end-user docs site) only a locally packaged source-only build can show this dialog; released apps never do, so no end-user page changes.
- **Out of scope**: anti-tamper / trust decisions on the manifest (it is a diagnostic hint only); capturing the floating `npm install` exit status (it is ignored by design, `bundle-server.mjs:403-408`; GO/NO-GO gates catch real failures); cleaning the unused error imports in `server-lifecycle.ts:21-22`.
- **Ordering**: group `electrun-execution` lands this after `electron-platform-extraction` (which also edits `main.ts`); textual merge only.

## Discipline Skills

None of the `eng-disciplines` checkpoint signals apply: no auth/secrets/PII/untrusted input (the manifest is a local build artefact used only for an error message), no latency budget (read only on the startup failure path), no new endpoint/job/external call, and no irreversible migration (the schema widening is additive and revertible). Standard `review-code` runs before commit.
