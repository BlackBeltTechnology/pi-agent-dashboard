# DOX — packages/electron

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `forge.config.ts` | Electron Forge 8 config: `.deb` maker only (DMG + AppImage + NSIS come from electron-builder), icon,… → see `forge.config.ts.AGENTS.md` |
| `scripts/_cli-tools.json` | Pins of the bundled agent CLI tools (rg, fd, jq, uv): version, repo, licence URLs, SHA-256 per target. Bump = edit version + all hashes. See change: bundle-agent-cli-tools. |
| `scripts/_git-version.json` | Pinned dugite-native Windows git+sh bundle: `dugiteNativeTag` `v2.53.0-4`, `assetInfix` `v2.53.0-4098283` (a… → see `scripts/_git-version.json.AGENTS.md` |
| `scripts/_node-version.sh` | Single source of the bundled Node: `BUNDLED_NODE_VERSION="v24.22.0"`, `BUNDLED_NODE_MAJOR="24"`. → see `scripts/_node-version.sh.AGENTS.md` |
| `scripts/assert-bundled-plugins-complete.mjs` | Built-bundle plugin-completeness gate (change: add-nightly-verdaccio-build). → see `scripts/assert-bundled-plugins-complete.mjs.AGENTS.md` |
| `scripts/assert-bundled-bash-resolvable.mjs` | win32 build gate: proves the SHIPPED pi `getShellConfig()` resolves the SHIPPED bundled `usr/bin/bash.exe`… → see `scripts/assert-bundled-bash-resolvable.mjs.AGENTS.md` |
| `scripts/assert-bundled-server-plugin-load.mjs` | Built-bundle plugin-LOAD gate (change: fix-browser-plugin-vendor-specifier-resolution, X13). → see `scripts/assert-bundled-server-plugin-load.mjs.AGENTS.md` |
| `scripts/assert-bundle-file-budget.mjs` | Packaged file-count budget gate. CLI `<resourcesDir> --platform <p> --arch <a> [--budget <n>]`; exports… → see `scripts/assert-bundle-file-budget.mjs.AGENTS.md` |
| `scripts/assert-bundle-layout.mjs` | Built-bundle layout gate. `checkBundleLayout(serverDir)` → `{ok, errors[]}`: `packages/` == `[dist]`,… → see `scripts/assert-bundle-layout.mjs.AGENTS.md` |
| `scripts/assert-cli-tools.mjs` | Checks `resources/tools/` or the packaged copy: files, licences, header arch, reported version, macOS minimum, signature team (`--app`). See change: bundle-agent-cli-tools. |
| `scripts/assert-keyring-bundle.mjs` | GO/NO-GO for the OS-keychain binding in the bundled server. → see `scripts/assert-keyring-bundle.mjs.AGENTS.md` |
| `scripts/assert-mac-bundled-node-keyring.mjs` | macOS build gate (darwin only; no-op elsewhere): `codesign -d --entitlements -` on `Resources/node/bin/node`… → see `scripts/assert-mac-bundled-node-keyring.mjs.AGENTS.md` |
| `scripts/assert-release-lock-bundle.mjs` | CLI + `checkReleaseLockBundle(dir, version)`: fails unless `runtime-manifest.json` has `installMode:… → see `scripts/assert-release-lock-bundle.mjs.AGENTS.md` |
| `scripts/assert-runnable-bundle.mjs` | Runnable-bundle assertion per electron leg. win32 requires `git/cmd/git.exe`, `git/usr/bin/sh.exe` +… → see `scripts/assert-runnable-bundle.mjs.AGENTS.md` |
| `scripts/assert-packaged-preloads.mjs` | CLI + `missingPreloads(buildDir)`/`REQUIRED_PRELOADS`: exits 1 naming every missing `preload.js` /… → see `scripts/assert-packaged-preloads.mjs.AGENTS.md` |
| `scripts/download-cli-tools.mjs` | Fetches pinned CLI tools into `resources/tools/` (hash before unpack, staging + swap, no-op when current); builds macOS `jq` from source. See change: bundle-agent-cli-tools. |
| `scripts/lib/cli-tools.mjs` | Shared by the two scripts above: pin reader, folder layout, `resolveToolsArch`. See change: bundle-agent-cli-tools. |
| `scripts/main-bundle-guard.mjs` | Rollup plugin `mainBundleGuard()` (in `vite.main.config.ts`) + pure `findBundleViolations`: fails the main… → see `scripts/main-bundle-guard.mjs.AGENTS.md` |
| `scripts/bundle-server.mjs` | Bundles the dashboard server into `resources/server` for the Electron app: copies workspace +… → see `scripts/bundle-server.mjs.AGENTS.md` |
| `scripts/build-installer.sh` | Local installer build. Bundle freshness: rebundles when `.bundle-stamp` missing or any path printed by… → see `scripts/build-installer.sh.AGENTS.md` |
| `scripts/build-windows-zip.sh` | Local Windows ZIP/installer build (native win32 path + Docker cross path). → see `scripts/build-windows-zip.sh.AGENTS.md` |
| `scripts/docker-make.sh` | Docker cross-build driver (linux/win32): `bundle-server.mjs --source-only`, in-container `npm install`,… → see `scripts/docker-make.sh.AGENTS.md` |
| `scripts/bundle-watch-paths.mjs` | Prints the bundle freshness watch set, one repo-relative path per line: `packages/<dir>/src` + `package.json`… → see `scripts/bundle-watch-paths.mjs.AGENTS.md` |
| `scripts/lib/ensure-bundled-bash-exe.mjs` | `ensureBundledBashExe(gitDir)`: copies `usr/bin/sh.exe` → `usr/bin/bash.exe` (pi `getShellConfig` resolves… → see `scripts/lib/ensure-bundled-bash-exe.mjs.AGENTS.md` |
| `scripts/lib/bundled-manifest.mjs` | `rewriteBundledManifest(pkgJson)`: pure; drops `devDependencies` + `scripts.prepare` (empty `scripts` removed) for bundled workspace manifests in `bundle-server.mjs`. See change: dashboard-grant-pipeline-trust. |
| `scripts/lib/prune-bundle.mjs` | Shared bundle prune (used by `bundle-server.mjs`, `docker-make.sh --finalize`). → see `scripts/lib/prune-bundle.mjs.AGENTS.md` |
| `scripts/lib/release-lock.mjs` | Plain-Node release-lock helpers: `parseReleaseLockArgs`, `readBundledWorkspaceDirs`/`readBundledWorkspaces`,… → see `scripts/lib/release-lock.mjs.AGENTS.md` |
| `scripts/codesign-strict-check.sh` | darwin guard: `ditto`-copies the packaged `.app`, ad-hoc signs the COPY (`codesign --force --deep --sign -`),… → see `scripts/codesign-strict-check.sh.AGENTS.md` |
| `scripts/download-git-windows.mjs` | Downloads + SHA-256-verifies + extracts pinned dugite-native tarball into `resources/git/` (win32 only, no-op… → see `scripts/download-git-windows.mjs.AGENTS.md` |
| `scripts/appimage-start-test.sh` | `<file.AppImage> <fuse3\|fuse>`: runs the AppImage directly (not unpacked) in a privileged Ubuntu 24.04 (`fuse3`) / 22.04 (`fuse`) container, non-root, home outside `/tmp`, Xvfb; waits 90 s for `/api/health`. Exit 0/1/2; prints launcher output on failure. Run by `_electron-build.yml` Linux legs. See change: add-linux-install-methods (D2). |
| `scripts/download-node.sh` | Downloads + strips official Node (`BUNDLED_NODE_VERSION`) into `resources/node/` (darwin/linux). → see `scripts/download-node.sh.AGENTS.md` |
| `scripts/inject-update-min-system-version.mjs` | CLI: injects `minimumSystemVersion` (from `scripts/macos-floor.mjs`) into an EMITTED `latest-mac.yml`. → see `scripts/inject-update-min-system-version.mjs.AGENTS.md` |
| `scripts/macos-floor.mjs` | Single source of truth for the macOS floor + the pure predicates the CI floor check runs. → see `scripts/macos-floor.mjs.AGENTS.md` |
| `scripts/relativize-extra-resource-links.mjs` | packager `afterCopyExtraResources` logic. `relativizeExtraResourceLinks({resourcesDir, extraResource,… → see `scripts/relativize-extra-resource-links.mjs.AGENTS.md` |
| `scripts/scan-packaged-symlinks.mjs` | CLI + `scanPackagedSymlinks({scanDir, appRoot})`: fails (exit 1, `::error::` per link) on any symlink under… → see `scripts/scan-packaged-symlinks.mjs.AGENTS.md` |
| `scripts/verify-macos-floor.mjs` | CLI wrapper, two phases. (1) Canary: resolves electron dir via… → see `scripts/verify-macos-floor.mjs.AGENTS.md` |
| `scripts/rebuild-blockmap.mjs` | CLI + `rebuildBlockmap(installer)`: rewrites `<installer>.blockmap` from the signed file via app-builder-lib's internal `buildBlockMap`. See change: windows-authenticode-signing. |
| `scripts/verify-windows-signatures.ps1` | `-Policy test-signing\|release-signing -Files … [-Zip …]`: fails unless each file (and `pi-dashboard.exe` in the ZIP) has the expected SignPath signer; release also needs status `Valid` + timestamp. See change: windows-authenticode-signing. |
| `scripts/zip-roundtrip-check.sh` | darwin guard `<src.app> <update.zip>`: extracts the ZIP (`ditto -x -k`, else `unzip`) into… → see `scripts/zip-roundtrip-check.sh.AGENTS.md` |
| `scripts/verify-update-gate-scope.mjs` | CLI: asserts the emitted update metadata carries the macOS gate AND is correctly scoped. → see `scripts/verify-update-gate-scope.mjs.AGENTS.md` |
| `scripts/server-launch-helpers/README.md` | Manual server-launch helpers overview. Three self-locating scripts boot bundled server without Electron… → see `scripts/server-launch-helpers/README.md.AGENTS.md` |
| `vite.main.config.ts` | Vite config for Electron main process build. Entry `src/main.ts`, ES output `.vite/build/main.js`. Externalizes Node builtins + `node:` prefixes + `electron` only; `electron-updater`, `ws` bundled. `rolldownOptions.platform: "node"` (bundled `require` → `createRequire`). Plugin `mainBundleGuard()`. See change: fix-electron-updater-packaging.  See change: upgrade-build-toolchain. |
| `vite.preload.config.ts` | Vite config for Electron preload build. Entry `src/preload.ts`, CJS output. → see `vite.preload.config.ts.AGENTS.md` |
| `vite.preload-main.config.ts` | Vite config for the main-window preload build. Entry `src/preload-main.ts`, CJS output, same externals as… → see `vite.preload-main.config.ts.AGENTS.md` |
| `vitest.budget.config.ts` | Third vitest project, registered at root after build-contract. → see `vitest.budget.config.ts.AGENTS.md` |
| `vitest.build-contract.config.ts` | SECOND vitest project for this package, scoped by explicit filename to the BUILD-CONTRACT tests… → see `vitest.build-contract.config.ts.AGENTS.md` |
| `vitest.config.ts` | Vitest config for electron package. Includes `src/**/__tests__/**/*.test.ts`, node env, `forks` pool,… → see `vitest.config.ts.AGENTS.md` |
