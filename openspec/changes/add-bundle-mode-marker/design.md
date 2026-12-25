# Design — add-bundle-mode-marker

## Context

- `bundle-server.mjs` (cited by symbol, its line numbers shift often) writes `resources/server/runtime-manifest.json` via `stampRuntimeManifest()` in both paths: the `if (SOURCE_ONLY)` branch (stamp, then `process.exit(0)`) and the full path (before the `.bundle-stamp` freshness write). `installMode` (module-level `let`) is set to `"release-lock"` or `"floating"` only on the full path; source-only manifests carry no `installMode`.
- Manifest reader/writer: plain ESM `packages/shared/src/runtime-overlay/manifest.mjs` (+ `manifest.d.mts`), shared by the build script (plain Node) and the TS runtime. Strict shape: `INSTALL_MODES` (`:17`), `OPTIONAL_KEYS` (`:19`), `validProvenance` (`:32`); unknown keys are dropped by `parseRuntimeManifest`.
- `docker-make.sh` (linux/win32 cross-build, `set -euo pipefail`) runs `bundle-server.mjs --source-only` (`:82`), then `npm install --omit=dev … | tail -5 || true` in the container (`:93`; failure masked by design), symlink materialization, `prune-bundle.mjs --finalize .` (`:124`).
- `launch-source.ts`: `LaunchSourceProbes = {healthProbe, existsSync}` (`:143-146`), defaults in `buildProbes` (`:246`); `probeBundled` is `existsSync`-only (`:285-294`); pinned failure throws `PinnedSourceUnavailableError` (`:369`); chain `["devMonorepo","localLink","overlay","bundled"]` (`:374`); exhaustion throws `BundledServerMissingError` (`:380`).
- `main.ts` startup catch: `PinnedSourceUnavailableError` arm `:962`, `BundledServerMissingError` arm `:973`; `safeOpenExternal` `:445`. `RELEASES_URL` lives in `update-dialogs.ts:12` (parity-tested against electron-builder publish).
- `resolveExpectedRuntime` (`runtime-overlay-main.ts:170`) swallows any resolver throw → `{source:"unknown"}`; a new error subclass stays silent there.

## Goals / Non-Goals

- Goal: a source-only bundle that cannot launch shows a dialog naming the real cause and pointing to the Releases page.
- Goal: no second marker file; no behaviour change for runnable bundles; no extra I/O on the happy path.
- Non-goal: trust/tamper decisions from the manifest; capturing the floating install exit status; changing CI workflows (already guarded).

## Decisions

```mermaid
flowchart TD
  B["bundle-server.mjs"] -->|"--source-only"| S["manifest installMode=source-only, bundledAt"]
  B -->|"full (floating / release-lock)"| F["manifest installMode=floating|release-lock, bundledAt"]
  S -->|"docker-make.sh: npm install + finalize"| R["restamp-installed-manifest.mjs → installMode=floating"]
  L["selectLaunchSource()"] -->|"chain exhausted OR pinned bundled fails"| M{"readRuntimeManifest(resources/server)"}
  M -->|"installMode = source-only"| E1["SourceOnlyBundleError → Source-Only Build dialog"]
  M -->|"else / null"| E2["BundledServerMissingError (today) / PinnedSourceUnavailableError (pinned)"]
```

### D1 — Carrier: extend `runtime-manifest.json` (human decision, option A)
`INSTALL_MODES` adds `"source-only"`; `OPTIONAL_KEYS` adds `bundledAt` (non-empty string, else the manifest is invalid). `RuntimeInstallMode` = `"release-lock" | "floating" | "source-only"`; `RuntimeManifest.bundledAt?: string`. `lockVersion` stays legal only with `release-lock`. Producers always write ISO-8601 (`toISOString()`); the reader deliberately checks only for a non-empty string (diagnostic display, no date math).
Rejected: separate `.bundle-mode.json` (third marker in `resources/server/` beside `runtime-manifest.json` and `.bundle-stamp`; a `.ts` helper cannot be imported by the plain-Node build script); inferring from absent `node_modules/` (no build change but cannot tell a source-only build from a damaged install).

### D2 — Stamp in `bundle-server.mjs`
`const BUNDLED_AT = new Date().toISOString()` at run start (beside `SOURCE_ONLY`). In the `SOURCE_ONLY` branch, `installMode = "source-only"` immediately before `stampRuntimeManifest()`. `stampRuntimeManifest()` always adds `bundledAt: BUNDLED_AT`. No other ordering change; `.bundle-stamp` stays full-path only.

### D3 — Docker restamp helper
New `packages/electron/scripts/lib/restamp-installed-manifest.mjs`: exported `restampInstalledManifest(serverDir)` + `main(argv)` CLI (`node …/restamp-installed-manifest.mjs <serverDir>`, run when invoked directly). Imports the shared manifest module by relative path, like `bundle-server.mjs:49`. Preconditions, all checked before any write: (1) `readRuntimeManifest` returns a manifest with `installMode === "source-only"`; (2) the canonical server entry `node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` exists (same path `getBundledCliPath` probes); (3) `node_modules/@earendil-works/pi-coding-agent/package.json` parses with a non-empty `version`. Any failure → throw naming the reason; CLI prints it and exits 1, so the `set -e` build fails and the manifest stays untouched. Then it writes `{...manifest, installMode: "floating", piVersion}`; `bundledAt` and identity fields preserved. This is a minimum launchability check behind the masked `npm install`, not a completeness check: a partial install missing another dependency (e.g. `fastify`) still passes and is marked `floating`, which is acceptable for a diagnostic hint. It does not change the npm exit policy (a usable tree passes whatever npm returned). A subprocess test (`process.execPath`) proves the real entry point and its exit status. `docker-make.sh` calls it right after `prune-bundle.mjs --finalize .` (`:124`), same `/build/$ELECTRON_DIR/scripts/lib/` path style. `floating` is accurate: the container install is a range-based `npm install`.
Other `--source-only` callers (`test-electron-install.sh`, `spike-source-only-bundle.sh`) boot the server directly in Docker, never via the Electron resolver; their manifests may stay `source-only`.

### D4 — Runtime read only on the failure path
`LaunchSourceProbes` gains `readRuntimeManifest(root: string): RuntimeManifest | null` (default: shared `readRuntimeManifest`). Private helper `bundledFailure(opts, probes)` returns `SourceOnlyBundleError` when `opts.resourcesPath` is set and the manifest at `<resourcesPath>/server` has `installMode === "source-only"`, else `null`. Used:
- chain exhaustion (`:380`): `throw bundledFailure(...) ?? new BundledServerMissingError(getBundledCliPath(...))`;
- pinned branch (`:369`): when `opts.preferOverride === "bundled"`, `throw bundledFailure(...) ?? new PinnedSourceUnavailableError("bundled")`. Other pinned kinds unchanged.
`probeBundled` stays `existsSync`-only, so the happy path does no extra I/O.

### D5 — `SourceOnlyBundleError extends BundledServerMissingError`
Fields: inherited `cliPath`, `bundledAt: string | null`; `name = "SourceOnlyBundleError"`; message: `This build was packaged from a source-only server bundle (bundled <bundledAt|unknown time>) and does not include the dependencies needed to start the dashboard. Download a release, or rebuild the app without --source-only.` `BundledServerMissingError` gains an optional second constructor parameter `message` (default: today's text), so the subclass passes its own text through `super` and neither `message` nor `stack` mentions a corrupted install. Subclassing keeps every existing `instanceof BundledServerMissingError` site correct; `main.ts` checks the subclass first. The releases URL is not baked into the error (dialog concern). `err.message` carries the fix because the loading page's "Start server" button shows it raw (`Launch failed: <reason>`, from `requestServerLaunch()`), e.g. when the app was attached and that server stopped. The tray launch and the owned-server restart use the same function but drop the reason today for every kind of failure; showing it there is a separate, general improvement and out of scope. Not covered: switching the runtime to `bundled` (Settings, app menu) uses `sourceFor()` in `runtime-overlay-main.ts`, which never calls the resolver and keeps reporting `missing_file <cliPath>`; out of scope: `switchRuntime` then rolls back to the previous runtime, as today. The surfaces above keep their current behaviour (text only, no Releases button), and `respawnAfterZombieStop` keeps its caller's handling; only cold startup gets the dialog, which has its own copy (D6).

### D6 — Dialog helper, deps-injected
`packages/electron/src/lib/source-only-dialog.ts`: `showSourceOnlyBundleDialog(err, {showMessageBox, openExternal})` — `type: "error"`, title `"PI Dashboard — Source-Only Build"`, `message: "This build cannot start the dashboard"`, and a `detail` of paragraphs separated by a blank line (accepted mock option B): (1) `It was packaged with --source-only, so the server's dependencies are missing. Reinstalling the same build does not help.` (2) `Download a release, or rebuild the app without --source-only.` (3) `RELEASES_URL` (4) `Bundled: <bundledAt>`, omitted when `bundledAt` is `null`. macOS does not show `title`, so the headline must stand alone. Buttons `["Open Releases Page", "Close"]`, `defaultId: 0`, `cancelId: 1`. No CI instruction: `source_only_bundle` is an input of the reusable `_electron-build.yml` (`workflow_call`) only, and `ci-electron.yml` already hardcodes it `false`. Response `0` → `openExternal(RELEASES_URL)`. Same deps pattern as `showUpdateFailureDialog` (testable without Electron), but `openExternal` returns `Promise<void>` and the helper awaits it, because this caller quits right after. `main.ts` arm: `closeSplash()`, `logLaunchSource("error", err.message)`, `await showSourceOnlyBundleDialog(err, { showMessageBox: (o) => dialog.showMessageBox(o), openExternal: openExternalAndWait })`, `app.quit()`, `return`.
- **Awaitable open.** `safeOpenExternal` drops the `shell.openExternal` promise, so quitting next could lose the hand-off. Its body moves into `async function openExternalAndWait(url): Promise<void>` (same allowlist, same two log lines, never rejects). `openExternalIfAllowed` takes a `void` callback and returns a boolean, so the inner `open` stores the promise in an outer variable (`opened = shell.openExternal(u).catch(…)`, initially `Promise.resolve()`) and the function ends with `await opened`. The literal call `openExternalIfAllowed(url, open)` stays (`renderer-boundary.test.ts:103`). `safeOpenExternal(url): void` becomes a wrapper that ends in `.catch(...)`. Changing `safeOpenExternal` itself to return a promise is rejected: `noFloatingPromises` would flag its callers and `renderer-boundary.test.ts:104-105` (test T3) pins their exact form. `shell.openExternal(` must stay a single occurrence (`renderer-boundary.test.ts:102`).
- **Bounded wait.** `showSourceOnlyBundleDialog` waits for `openExternal` for at most 5 s (`OPEN_EXTERNAL_TIMEOUT_MS = 5000`, timer cleared on settle), then returns so the app quits. A rejection counts as settled: the helper catches it, so `app.quit()` always runs. Without a bound, an OS open that never settles would leave a windowless process holding the single-instance lock.
- **Logging.** `logLaunchSource` in `launch-source.ts` (`:233`) becomes exported and is called from the arm, so the cause reaches `~/.pi/dashboard/server.log`. It is not called in the resolver: `resolveExpectedRuntime` shares it and must stay write-free.

## Risks / Trade-offs

- Schema widening read by an older parser → `null` manifest. Only reachable through a locally built source-only bundle run by an older shell, which already cannot launch. Overlays never carry the new values.
- Docker restamp now fails a cross-build whose finalized tree lacks the server entry or the installed pi; a tree without `cli.ts` was unlaunchable anyway. A tree with `cli.ts` but no root-level pi passed before and now fails: a deliberate new build gate, because the bundle is required to ship pi (spec "Bundled dashboard server ships the pi runtime").
- Docker restamp forgotten in a future cross-build script → runnable bundle shows the source-only dialog only if it also lacks `cli.ts`, i.e. it is broken anyway; misclassification is cosmetic. A static test pins the docker-make call.
- Textual contention: `main.ts` (electron-platform-extraction lands first), `bundle-server.mjs` (other active changes add GO/NO-GO blocks; the D2 edits sit at the `SOURCE_ONLY` constant, its branch and `stampRuntimeManifest()`, not among the gates).

## Migration / Rollback

No data migration. Rollback = revert; existing installs unaffected (manifest values are only produced by new builds).
