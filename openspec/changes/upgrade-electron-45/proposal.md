## Why

The desktop app ships Electron 44 (`44.9.0` today, `44.9.1` after
`bump-runtime-security-advisories`). Electron 45 is the current stable line
(`45.8.2`, 2026-12-18). Electron 44 stops getting security fixes on
2027-03-02, 45 on 2027-04-27.

The desktop package also carries two dead build dependencies:

- `appdmg` (root `optionalDependencies`) has no consumer. The DMG is built by
  `electron-builder`. It still ships in the published root package, so npm
  installs of the dashboard can pull it and its native addons.
- `electron-icon-builder` is used only by the manual `icons` script. It pulls
  `phantomjs-prebuilt`, `request` and `jimp` 0.16.

After the lockfile refresh, 1 critical and 4 high advisories exist only
because of these two packages. `sharp` 0.33 adds 3 more high ones.

## What Changes

- **Electron → exact `45.8.2`.**
  - The macOS floor stays 13.0. The prebuilt still declares `minos 13.0`, so
    the update gate (`22.0.0`) and every floor site stay unchanged.
  - Embedded Node goes 24.22.0 → 24.24.0. It is still outside our Node 26
    range, so it is still never used to run the server.
  - The bundled Node (`v26.13.0`) does not change.
  - No Electron 45 breaking change hits a call site here (audit in
    design.md).
- **The deprecated sync `safeStorage` API stays for now.** It works in 45 and
  prints a deprecation line. Electron 46 removes it. The async migration is a
  separate change, due before Electron 46 (owner decision 2026-12-27).
- **Remove `appdmg`** and its leftovers: the `fs-xattr` and `macos-alias`
  build entries and the outdated `.npmrc` comment. `engine-strict` stays.
- **Replace `electron-icon-builder`** with a small in-repo script that uses
  `sharp` and `png-to-ico`. `npm run icons` keeps its name and its outputs.
  The committed icons are not regenerated.
- **`build-installer-assets.mjs` gets an `--out <dir>` option**, so a test can
  check its output without writing into the repo.
- **`sharp` `^0.33.5` → `^0.35.6`, `png-to-ico` `^2.1.8` → `^3.0.2`**
  (devDependencies, build-time only).
- **Clean up what these removals make dead:**
  - `phantomjs-prebuilt` and `sharp` build entries in `pnpm-workspace.yaml`
  - the `which@<2` override
  - the `cross-spawn` 6.x override that the blocker change adds for `appdmg`
  - the `bzip2` install in `_smoke.yml` and `Dockerfile.build`
- **The Ubuntu 22.04 AppImage smoke also runs on the arm64 leg.** It skips
  arm64 today for a reason that no longer holds.
- **The first release with Electron 45 goes out as a release candidate first.**
  After the public release, fixes go forward on 45.x only; there is no way back
  to 44 (owner decision 2026-12-27).
- **Raise the pinned-major guard** from 44 to 45 in the spec and its test, as
  the Electron 44 change did.

Not in scope:

- Electron 46.
- `electron-updater` 7 and `electron-builder` 27 (both alpha).
- Electron Forge: the blocker's refresh already moves it to 8.1.2.
- Vite: owned by `upgrade-build-toolchain`.
- The remaining build-only advisories under Forge and `electron-builder`:
  `tar` 7 (no fix within 7.x; `upgrade-openspec-cli-2` re-triages it) and
  `brace-expansion` via `@electron/asar`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `electron-build-pipeline`: "Supported macOS versions" — the lowest allowed
  Electron major moves from 44 to 45. The macOS 13 floor is unchanged.

- `electron-app-icons`: "PWA icons updated" — the spec now matches reality. The
  PWA icons share the design but have their own full-bleed crop, and the icon
  script does not write them. The files do not change.

## Impact

- Code:
  - `packages/electron/package.json`, root `package.json`, `.npmrc`
  - `pnpm-workspace.yaml`, `pnpm-lock.yaml`
  - `packages/electron/scripts/build-app-icons.mjs` (new) and
    `build-installer-assets.mjs` (`--out`)
  - `packages/electron/scripts/{macos-floor.mjs,Dockerfile.build}` and
    `packages/electron/forge.config.ts` (comments; `bzip2` in the Dockerfile)
  - Tests: `electron-version-pin.test.ts`, new `build-app-icons.test.ts` and
    `build-installer-assets.test.ts` in `packages/electron/src/__tests__/`,
    `packages/electron/vitest.build-contract.config.ts` (lists them for CI),
    and `packages/shared/src/__tests__/pnpm-migration-contract.test.ts`
  - `.github/workflows/_smoke.yml`, `.github/workflows/_electron-build.yml`
    (AppImage smoke condition, comments)
- Users: no visible change. macOS 13+, Windows 10+ and the current Linux
  floor (glibc 2.35 test image) stay supported.
- Blocker: `bump-runtime-security-advisories` (refreshed lockfile,
  `electron` 44.9.1, the `cross-spawn` 6.x override, Forge 8.1.2).
- Related: `upgrade-build-toolchain` edits `packages/electron/package.json`
  and its Vite configs. The others are in `dependencies.yaml`.
- Migration: none. Stored credentials keep their format.
- Rollback: each bump is its own commit. See design.md.
- Docs: none - runtime and build tooling only; no docs-site page names an
  Electron or macOS version. Developer docs under `docs/` are updated via
  DocScribe.
- Mockup: skipped - version bump with no intended visual change; the
  committed icons are untouched.

## Discipline Skills

- `security-hardening`: replaces the shipped Chromium/Node runtime and
  removes a critical advisory from the build tree.
- `doubt-driven-review`: a released Electron major reaches users through the
  auto-updater and cannot be pulled back from them.
- `review-code`: before commit.
