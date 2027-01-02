# Test Plan — add-linux-install-methods

Stage: design   Generated: 2027-01-02

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | AppImage needs no FUSE 2 library | EP | L1 | automated | committed `electron-builder.yml` | parity test reads it | `toolsets.appimage` is `1.0.3` |
| E2 | AppImage needs no FUSE 2 library | EP over systems | electron | automated | built AppImage, x64 and arm64; Ubuntu 24.04 with `fuse3`, no `libfuse.so.2`; non-root user, home outside `/tmp` | AppImage is run directly under Xvfb | `/api/health` returns 200 within 90 s |
| E3 | AppImage works with FUSE 2 mount tools | EP over systems | electron | automated | same files; Ubuntu 22.04 with only `fuse` | AppImage is run directly under Xvfb | `/api/health` returns 200 within 90 s |
| E4 | Install commands follow the release | decision table | L1 | automated | page fixture at v0.13.0; release v0.14.0 with both `.deb` and both AppImages | sync rewrites the page | `.deb` and AppImage commands contain `0.14.0`, neither contains `0.13.0`, both visible |
| E5 | Install commands follow the release | decision table | L1 | automated | release v0.14.0 without `pi-dashboard_0.14.0_arm64.deb`; second case: that file renamed to `..._aarch64.deb` | sync rewrites the page | `.deb` block hidden, AppImage block visible and at `0.14.0`, in both cases |
| E6 | AppImage commands appear only with the working AppImage | BVA | L1 | automated | `data-after-release="v0.13.0"` with releases v0.13.0, v0.13.1 and v0.14.0; `off` with v0.14.0 | sync rewrites the page | hidden, visible, visible; hidden |
| E7 | Manual check on a Linux install without self-update | decision table | L1 | automated | packaged app: Linux without `APPIMAGE`, Linux with it, macOS, Windows | `checkForUpdatesNow()`, updater reports no newer version | only the first returns the no-self-update result, without calling `checkForUpdates()`; the others return `up-to-date` |
| E8 | Newer shell needed on an install without self-update | EP | L1 | automated | packaged Linux without `APPIMAGE`; runtime release that needs a newer shell | the update offer is acted on | the GitHub Releases URL is opened; no app download starts |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| F1 | Linux install commands | state transition | L3 | automated | built site at 375 and 1280 px | open `/#install-linux`, then pick "npm (CLI)" and "Linux" by keyboard | Linux tab selected on load; exactly one panel visible after each step; no horizontal page scroll |
| F2 | Manual "Check for updates…" menu item | state transition | L1 | automated | no-self-update result | menu item is chosen; the dialog's first button is pressed | dialog text lacks "up to date"; `openExternal` gets the Releases URL |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | CI starts the packaged AppImage | fault injection | electron | automated | published v0.13.0 arm64 AppImage (launcher needs `libz.so`) | start test runs on it | test exits non-zero and prints `libz.so` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Existing AppImage installs can update | state transition | — | manual-only | v0.13.0 repacked with the old launcher and a local feed, x64 and arm64; new build on the feed | user accepts the update and restarts | new version starts, reports its version, and a new check works [needs desktop sessions on both architectures] |
| M2 | Linux install commands | real environment | — | manual-only | clean Ubuntu 24.04 desktop | paste the `.deb` commands; start the AppImage | both open from the desktop; sandbox state recorded [hardware and desktop judgment] |
| M3 | Linux install commands | EP over systems | — | manual-only | Ubuntu 22.04, 24.04, Debian 12, 13 containers with `wget` | paste the page's `.deb` commands for the current release | `/usr/bin/pi-dashboard` exists on each [depends on a published release] |

## Coverage summary

- Requirements covered: 10/10
- Scenarios by class: edge 8 · perf 0 · frontend 2 · error 1 · manual 3
- Scenarios by level: L1 7 · L2 0 · L3 1 · electron 3
- Scenarios by disposition: automated 11 · manual-only 3

## New infra needed

- F1 serves `site/dist` with `site/design-scratch/scripts/serve.mjs`; it needs no dashboard harness.
