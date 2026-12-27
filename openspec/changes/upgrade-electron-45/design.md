## Context

See proposal.md (Why). Facts below were checked on 2026-12-27 against
`develop@a5e7e83ef`. Spikes ran on macOS 26 arm64 only.

**Versions** (npm registry, `releases.electronjs.org`; Chromium, Node and ABI
also in `DEPS` and `build/args/all.gn` at tag `v45.8.2`; `minos` from the
spike's `verify-macos-floor.mjs` run, repeated by task 4.4)

| | 44.9.1 | 45.8.2 |
|---|---|---|
| Chromium | 152 | 156 |
| embedded Node | 24.22.0 | 24.24.0 |
| native module ABI | 149 | 150 |
| end of life | 2027-03-02 | 2027-04-27 |
| macOS `minos` | 13.0 | 13.0 |
| highest glibc symbol, Linux x64/arm64 | 2.25 | 2.25 |

- Electron 46.0.0 is scheduled for 2027-01-05. It embeds Node 26.15.1.
- `sharp` 0.35.6 and `png-to-ico` 3.0.2 are the latest. `appdmg` 0.6.6
  (2023) and `electron-icon-builder` 2.0.1 (2022) have no newer release.

**Facts that depend on the blocker's end state**

- `electron` starts at 44.9.1, not 44.9.0.
- Forge resolves to 8.1.2 and `electron-builder` to 26.18.0.
- A `cross-spawn@>=6 <6.0.10` override exists for `appdmg` > `execa`.

**Current code**

- The main process loads no native addon. `packages/electron/vite.main.config.ts`
  externalizes only Node builtins and `electron`. The server and its native
  modules run on the bundled Node (`v26.13.0`,
  `packages/electron/scripts/_node-version.sh`). The ABI change therefore has
  no effect.
- The DMG comes from `electron-builder`. `forge.config.ts` configures only
  `@electron-forge/maker-deb`, and `build-config-parity.test.ts` (E15) pins
  that. No file imports `appdmg`.
- `electron-icon-builder` is called only by the `icons` script
  (`packages/electron/package.json:20`). No workflow runs it. The icons in
  `packages/electron/resources/` are committed.
- `electron` has no install script (`npm view electron@45.8.2 scripts` is
  empty). After a pin change `pnpm install` leaves no `dist/`.
  `verify-macos-floor.mjs` checks that prebuilt first and exits 1
  (`sample-missing`) without it. CI runs `node install.js` for this
  (`_electron-build.yml`, "Install the Electron prebuilt").
- `sharp` and `png-to-ico` are used only by
  `packages/electron/scripts/build-installer-assets.mjs`, on the Windows legs
  (`_electron-build.yml:1162`, `build-windows-zip.sh:202`).

### Electron 45 breaking changes against this code

| Change | Here |
|---|---|
| Sandboxed preloads lose `events`/`timers`/`url`, `Buffer`, `setImmediate` | Not hit. Preload sources import only `electron` and local modules; both built preloads contain only `require("electron")` |
| Sandboxed `ipcRenderer` uses a native `EventEmitter` | Same instance API. Spike: every bridge is exposed |
| Screen capture reported as `display-capture` | Still denied. `permissions.ts:16` is an allowlist without `media` or `display-capture`; server windows reuse it (`server-windows.ts:138`, `:797`). Only the logged name changes |
| `window.open()` children of unsandboxed windows | Not hit. Every `setWindowOpenHandler` denies or opens externally; no window sets `sandbox: false` |
| ASAR file descriptors only work through `fs` | Not hit. The three opens target real files: `server-keyring.ts:86`, `server-lifecycle.ts:549`, `launch-source.ts:221` |
| Sync `safeStorage` deprecated | Hit: `server-keyring.ts:193,257,271,453,457` and `browser-host/store.ts:18,33,41`. See D2 |

Do not apply (API unused): `contentTracing`, `chromeMediaSource`, Node
integration in workers, extension preloads, `requestStorageAccessFor`.

Electron 45 also reimplements `Menu` natively. That is not listed as
breaking, but `app-menu.ts` and `tray.ts` depend on it, so the Electron E2E
menu and tray specs are a required gate.

### Spike results

- `packages/electron/scripts/embedded-browser-contract.cjs` (temporary copy,
  only the Electron path and profile dir changed): 20/20 checks pass on
  44.9.0 and on 45.8.2.
- The built `preload-main.js` and `preload.js` in sandboxed windows expose
  the same bridges on both versions. `getDisplayMedia` is denied on both.
- The real `ServerKeyring` class with a mock keychain: data written by 44 is
  read by 45, and data written by 45 is read by 44. The async API reads sync
  data, and 44's sync API reads async data.
- `@electron/packager` 20.3.1 with 45.8.2: a minimal app packages, passes
  `codesign --verify --deep --strict` (ad hoc) and `verify-macos-floor.mjs`.
- Playwright 1.66.1 (the blocker's pin) launches and drives 45.8.2.
- Lockfile simulation, blocker's refresh only versus refresh plus this
  change, without the blocker's overrides:

| full `pnpm audit` | critical | high | moderate |
|---|---|---|---|
| refresh only | 7 | 50 | 68 |
| plus this change | 6 | 39 | 52 |

  Critical/high GHSAs that this change itself closes: `form-data` 2.3.3
  (1 critical, 1 high), `extract-zip` 1.7.0 (2 high), `image-size` 0.7.4
  (1 high), `sharp` 0.33.5 (3 high). The rest of the drop overlaps with the
  blocker or comes from re-resolution. No advisory path goes through `appdmg`
  or `electron-icon-builder` afterwards.

**Unverified:** Windows and Linux runtime behaviour, a real Keychain, DPAPI
or libsecret store. CI legs and the two manual checks in tasks.md cover them.
The in-app update from 0.13.0 cannot be tried before a public release: 0.13.0
ignores drafts and prereleases. That download and swap run in the installed
Electron 44 app and do not change here.

## Goals / Non-Goals

**Goals**
- Ship a supported Electron line with no behaviour change.
- Remove `appdmg`, `electron-icon-builder` and everything only they needed.

**Non-Goals**
- See "Not in scope" in proposal.md.
- Regenerating or redesigning the app icons.

## Decisions

### D1 — Pin Electron to exact 45.8.2 now (owner decision 2026-12-27)

- **Choice:** 45.8.2 as a literal, per "Electron devDependency pinned to
  literal version". If a newer 45.x is out at implementation time, take it and
  re-run the checks in tasks.md group 4.
- **Rejected:**
  - Stay on 44: security fixes end on 2027-03-02.
  - Wait for 46: it removes the sync `safeStorage` API, so the credential
    code must change first. It also embeds Node 26, which falls inside our
    server Node range. The never-used "run the server on Electron's own Node"
    fallback (`pick-node.ts`, `launch-source.ts:567`) could then become
    active. Both deserve their own change.

### D2 — Keep the sync `safeStorage` API in this change (owner decision 2026-12-27)

- **Context:** `ServerKeyring` and the browser-host stores are synchronous.
  `loadKeyring()` runs in `startServerWindows()`, and
  `savePaired`/`heal`/`setDeviceKey` save inline. Going async changes startup
  order and needs write ordering across all their callers.
- **Choice:** keep it. Accept the deprecation lines on stderr (one per
  method). A follow-up change moves to the async API before Electron 46.
- **Why it is safe to wait:** the on-disk format is compatible in both
  directions (spike), so the later migration needs no data conversion.
- **Rejected:** migrating here. It would mix a credential-code rewrite with a
  runtime bump, and a revert of one would revert both.

### D3 — The macOS floor and the update gate do not move

45.8.2 still declares `minos 13.0`, in the main binary and in the framework.
`macos-floor.mjs` values, `LSMinimumSystemVersion`,
`MACOSX_DEPLOYMENT_TARGET` and `minimumSystemVersion: 22.0.0` stay. Only the
comments that name the pinned line change.

### D4 — Delete `appdmg`, do not replace it

`electron-builder` already builds the DMG through its `dmg` target. There is
nothing to replace.

- `fs-xattr` and `macos-alias` leave both build lists in
  `pnpm-workspace.yaml`.
- The `.npmrc` comment explains `engine-strict` by the `macos-alias` build.
  Reword it to the current reason: the root `engines.node` range. The setting
  stays.

### D5 — A small in-repo icon script replaces `electron-icon-builder`

- **Choice:** `packages/electron/scripts/build-app-icons.mjs`. `sharp`
  resizes the master, `png-to-ico` writes the ICO, and a short function
  writes the ICNS container. Outputs match today's: `icon.icns`, `icon.ico`,
  and resized PNGs in the gitignored `resources/icons/`. An `--out <dir>`
  option lets checks run without touching the committed files. The module
  runs only when it is the entry script and loads `sharp` and `png-to-ico`
  inside that run, so a test can import the encoder alone.
- **ICNS types matter.** 16 px and 32 px at 1x must use `ic04`/`ic05` with
  `ARGB` run-length data, as in the committed file. The spike first used PNG
  data in `icp4`/`icp5`: `iconutil` accepted the file but decoded those two
  sizes to garbage. With `ic04`/`ic05` the decoded pixels are close to the
  committed icon: the mean difference is at most 4.3 of 255 in every channel.
  All other sizes use PNG entries.
- **PWA icons stay separate.** `electron-app-icons` says the script updates
  `public/icon-512.png` and `public/icon-192.png`. No tool ever did, and those
  files are full-bleed while the master has a transparent margin. The delta
  makes the spec say so: same design, own crop, never written by the script.
- **Rejected:**
  - `iconutil`: macOS only, and the script must run on any developer OS.
  - Another icon package: a new dependency for about 30 lines.
  - Dropping the script: `electron-app-icons` requires it.

### D6 — `sharp` 0.35 and `png-to-ico` 3 need no code change

- `sharp` 0.35 breaking changes do not apply. The script uses only `resize`,
  `grayscale`, `flatten`, `removeAlpha`, `raw`, `png`, `cache` and
  `concurrency`.
- `sharp` 0.35 has no install script, so `sharp` leaves both build lists. It
  now ships a win32-arm64 prebuild; 0.33.5 had none.
- `png-to-ico` 3 is ESM-only with a default export. The script already uses
  `await import()`.
- Spike: `build-installer-assets.mjs` runs unchanged. All four files keep
  their sizes. `header-banner.bmp` is byte-identical; `welcome-banner.bmp`
  differs by at most 2 of 255 per channel. The ICO bytes differ, so the
  logged SHA-256 values change once.

### D7 — Remove overrides only after checking the lockfile

- `which@<2`: its only consumers were `phantomjs-prebuilt` and
  `cross-spawn` 6 (via `appdmg`). In the simulated lockfile nothing else
  needs `which` 1.x. It can go only after both are gone (tasks 1.1 and 2.4).
- The override protects something real: `which` 1.x puts a slow Node script at
  `node_modules/.bin/which`, which shadows the system `which` in every test
  and `pnpm run`. A lockfile test takes over that protection.
- `cross-spawn@>=6 <6.0.10`: its removal condition is `appdmg` leaving.
- The other overrides stay.

### D8 — The Ubuntu 22.04 AppImage smoke also runs on arm64

- **Context:** the step in `_electron-build.yml:828-842` skips arm64 because
  "the arm64 leg cross-builds". That is outdated: the leg runs on
  `ubuntu-24.04-arm`. `ubuntu:22.04` exists for arm64 and the step's script
  names no architecture.
- **Choice:** drop `&& matrix.arch == 'x64'` and the outdated comment. No new
  job. The 45.8.2 arm64 prebuilt needs glibc 2.25 at most, so the floor itself
  is not expected to move; this proves that the packaged app starts.

### D9 — After release, recovery only goes forward (owner decision 2026-12-27)

- **Choice:** once users run 45, a bad release is replaced by a higher version
  on a 45.x line. There is no fallback to 44. The pinned-major guard rejects it,
  and Chromium 152 is not guaranteed to read a profile written by 156.
- **Gate before the public release:** the first release with Electron 45 goes
  out as an `-rc` tag first. `publish.yml` keeps that release a draft with the
  same signed installers, and 0.13.0 does not offer it as an update. Check M2
  must pass on it before the production tag.
- **Rejected:** keeping a 44.9.x recovery build ready. It needs a lower guard
  and a tested profile downgrade, and 44 ends on 2027-03-02 anyway.

## Seams under test

- `packages/electron/src/__tests__/electron-version-pin.test.ts`: catches a
  range, or a major below 45. Misses runtime behaviour.
- `verify-macos-floor.mjs` on every darwin leg: catches an upstream floor
  move.
- Pure ICNS encoder exported by `build-app-icons.mjs`: catches wrong chunk
  types, lengths or ARGB encoding.
- `node build-app-icons.mjs --out <tmp>`: catches wrong sizes, colour noise
  (compared with the committed `icon.icns`) and writes into `resources/`.
  Misses whether macOS accepts the container; the `iconutil` check in task 2.3
  covers that.
- `node build-installer-assets.mjs --out <tmp>`: catches a `sharp` or
  `png-to-ico` change that alters the ICO sizes or the BMP layout. No test or
  CI step looks at these files today.
- `pnpm-lock.yaml` read by `pnpm-migration-contract.test.ts`: catches
  `which` 1.x coming back after its override is gone.
- `embedded-browser-contract.cjs`: catches CDP and `WebContentsView`
  regressions in the embedded browser. Runs by hand.
- `tests/e2e-electron/*` (`ci-e2e-electron.yml`): catches preload, menu, tray
  and server-window regressions in a packaged app.
- `ci-electron.yml` build legs: catch packaging, NSIS, glibc (x64 and, with
  D8, arm64) and launch-smoke failures per OS. Miss an existing user profile;
  the manual checks M1 and M2 cover that.

## Risks / Trade-offs

- [A regression on Windows or Linux that the macOS spike cannot show] → all
  build legs and the Electron E2E matrix must be green before merge.
- [Native `Menu` behaves differently] → the `app-menu` and `tray-ownership`
  E2E specs are a required gate.
- [Users who updated cannot be moved back] → D9: profile check M1 before
  merge, release candidate check M2 before the public release, then forward only.
- [The arm64 smoke needs more than its 90 s budget] → it shows in the dispatch
  run of task 5.3, before merge.
- [Merging blocks production releases until M2 passes] → merge last, right after
  a release, and cut the `-rc` tag at once.
- [Electron 46 arrives in January and 45 ends in April] → D2's follow-up is
  the only known prerequisite for 46.
- [Another package needs `bzip2` in `_smoke.yml` or `Dockerfile.build`] → no
  script there unpacks a `.bz2`. Dispatch `ci-smoke.yml` before merge and
  build the Docker image once (task 2.6).

## Migration Plan

- **Migration:** none. No config, data or credential format changes.
- **Compatibility:** same OS floors. Clients on 0.13.0 get the update through
  the existing gate.
- **Order:** land after `bump-runtime-security-advisories`, and last of the
  `upgrade-*` changes, right after a production release. From this merge until
  check M2 passes, no production release may go out (D9). Anything merged but
  not yet released, including security fixes, would wait with it.
- One PR with one commit per task group.
- **Rollback before release:** revert the commit in question, then run
  `pnpm install`. Groups 2, 3 and 4 are independent. Reverting only group 1
  brings `cross-spawn` 6 back, so restore the `which@<2` override with it; the
  lockfile test fails until that is done.
- **Recovery after release (D9):**
  1. Set the release back to draft (`gh release edit v<version> --draft`). The
     updater stops offering it (`docs/release-process.md`, "Rollback: bad
     auto-update release").
  2. Ship a higher version on 45.x: revert our faulty commit, or pin another
     45.x patch. The profile stays on the same Chromium major.

## Open Questions

None. The owner confirmed D1, D2 and D9 on 2026-12-27.
