# Electron Build Methods

Three ways to build the Electron app. Each suits a different scenario.

## Comparison

| | **Local native** | **Docker (cross-compile)** | **CI (`publish.yml`)** |
|---|---|---|---|
| **Trigger** | `npm run electron:build` | `npm run electron:build -- --windows/--linux` | Git tag push (`v*`) |
| **Runs on** | Your machine | Docker container (Node 26 Debian) on your machine | GitHub-hosted native runners per platform |
| **macOS DMG** | ✅ native | ❌ | ✅ `macos-latest` (arm64) + `macos-15-intel` (x64) |
| **Linux .deb/.AppImage** | ✅ if on Linux | ✅ via Docker | ✅ `ubuntu-latest` (x64) + `ubuntu-24.04-arm` (arm64) |
| **Windows NSIS `Setup.exe`** | ❌ | ❌ | ✅ `windows-latest` (`electron-builder --win nsis`) |
| **Windows .zip** | ✅ if on Windows | ✅ via Docker | ✅ `windows-latest` |
| **Windows portable .exe** | ❌ removed | ❌ removed | ❌ removed |
| **node-pty native modules** | ✅ match host platform | ⚠️ cross-compiled — may mismatch target | ✅ always native match |
| **Bundled extensions** | ⚙️ opt-in: `BUNDLE_RECOMMENDED_EXTENSIONS=1` | ⚙️ opt-in: `BUNDLE_RECOMMENDED_EXTENSIONS=1` | ✅ always on (SPDX-checked, 15 MB budget) |
| **Bundled Node.js** | ✅ (`download-node.sh`) | ✅ (downloaded for Windows target) | ✅ per-platform download |
| **Code signing** | ❌ | ❌ | ✅ notarization (macOS); Windows Authenticode (SignPath) only when `WINDOWS_SIGNING_POLICY` set, stable releases only |
| **Upload to GitHub Release** | ❌ | ❌ | ✅ attached to draft release |

## Local native

Builds for the current host platform only.

```bash
npm run electron:build
# equivalent: bash packages/electron/scripts/build-installer.sh
```

Flags:
- `--arch x64` — override architecture
- `--skip-client` — skip web client rebuild
- `--mac-both` — arm64 + x64 DMGs on Apple Silicon (requires Rosetta 2)

Outputs in `packages/electron/out/make/`.

> **Windows**: local + Docker emit ZIP only. NSIS `Setup.exe` CI-only (`windows-latest`). Portable removed.

## Docker (cross-compile)

Builds Linux or Windows artifacts from any host with Docker. Docker must be running.

```bash
npm run electron:build -- --windows        # Windows .zip (no NSIS, no portable)
npm run electron:build -- --linux          # Linux .deb + .AppImage
npm run electron:build -- --linux --windows  # both
npm run electron:build -- --all            # native + Linux + Windows
```

Docker image: Node 26 Debian (`packages/electron/scripts/Dockerfile.build`).
Entrypoint: `docker-make.sh` — runs `electron-forge package`, then `zip`. ZIP only.

**Limitations:**
- Docker emits ZIP only for Windows. NSIS `Setup.exe` CI-only — needs Windows host (`electron-builder --win nsis`), no Wine. Portable removed.
- `node-pty` `.node` files Linux-compiled; mismatch real Windows runtime (use CI builds for distribution).

## CI (`publish.yml`)

Fires on `v*` tag push. Runs a native runner per platform in parallel.

```bash
# cut a release (see release-cut skill)
git push --follow-tags
```

Native runner matrix:

| Runner | Artifact |
|---|---|
| `macos-latest` | arm64 `.dmg` |
| `macos-15-intel` | x64 `.dmg` |
| `ubuntu-latest` | x64 `.deb` + `.AppImage` |
| `ubuntu-24.04-arm` | arm64 `.deb` |
| `windows-latest` | x64 NSIS `Setup.exe` + `.zip` |
| `windows-latest` (arm64 matrix entry) | arm64 NSIS `Setup.exe` + `.zip` |

Steps always enabled on CI, opt-in locally:
- `bundle-recommended-extensions.mjs` — clones bundled extension IDs (SPDX allowlist + 15 MB budget). Enable locally: `BUNDLE_RECOMMENDED_EXTENSIONS=1 npm run electron:build`.
- Code signing — notarization for macOS. Windows Authenticode via SignPath only when `WINDOWS_SIGNING_POLICY` set, stable releases only; unsigned when unset (today).
- Upload artifacts to draft GitHub Release (notes from matching `## [<version>]` in `CHANGELOG.md`).

## When to use each

| Scenario | Method |
|---|---|
| Quick local packaging test | Local native |
| Test Windows zip without a Windows machine | Docker `--windows` |
| Production release — all platforms, offline-capable; macOS notarised, Windows signed when `WINDOWS_SIGNING_POLICY` set | CI via tag push |

## Build Windows ZIP specifically

Dedicated script that runs the full pipeline (web → server → package → zip) with automatic platform detection:

```bash
# From macOS/Linux (cross-compiles via Docker)
./packages/electron/scripts/build-windows-zip.sh

# arm64 target
./packages/electron/scripts/build-windows-zip.sh --arch arm64

# Skip web client rebuild (already built)
./packages/electron/scripts/build-windows-zip.sh --skip-client

# On Windows (native, no Docker needed)
bash packages/electron/scripts/build-windows-zip.sh
```

### What the script does

| Step | Action | Native Win | Docker |
|------|--------|-----------|--------|
| 1 | `npm run build` — Vite web client | ✅ direct | ✅ direct (before Docker) |
| 2 | `bundle-server.mjs` — bundle + install + materialize → `resources/server/`; drop `packages/<dir>`; `prune-bundle.mjs` | ✅ direct | ✅ inside Docker |
| 3 | Native Win: strip non-win32 node-pty prebuilds (no second `npm install`). Docker: `docker-make.sh` install + `prune-bundle.mjs --finalize` | ✅ strip only | ✅ inside Docker |
| 4 | Download Windows Node.js → `resources/node/` | ✅ direct | ✅ inside Docker |
| 5 | `electron-forge package --platform win32` | ✅ direct | ✅ inside Docker |
| 6 | `zip` → `out/make/zip/x64/PI-Dashboard-win32-x64.zip` | ✅ direct | ✅ inside Docker |


## Related files

- `packages/electron/scripts/build-installer.sh` — main build script (orchestrates native + Docker)
- `packages/electron/scripts/docker-make.sh` — Docker entrypoint (package + zip)
- `packages/electron/scripts/Dockerfile.build` — Node 26 Debian build image
- `packages/electron/scripts/bundle-recommended-extensions.sh` — extension bundler (CI only)
- `.github/workflows/publish.yml` — CI release workflow
