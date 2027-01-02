# Test Plan — add-linux-rpm-package

Stage: design   Generated: 2027-01-02

"RPM containers" means Rocky 8, Rocky 10, Fedora and openSUSE Leap 16 on the leg's own architecture.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | One RPM per Linux architecture; Build-config parity lint | EP | L1 | automated | committed `electron-builder-rpm.yml` | parity test reads it | appId and executable as the other configs; `productName` and `packageName` `pi-dashboard`; menu name `PI Dashboard`; file name `PI-Dashboard-${version}-${arch}.${ext}`; `publish` null; output `out/rpm`; no `libXScrnSaver` |
| E2 | Supported RPM distributions; libXScrnSaver unavailable | EP over systems | electron | automated | built RPM, RPM containers | install with the default package manager, start as non-root | exit 0; `/api/health` returns 200 within 90 s; a window exists on Rocky 8 and Fedora without `--no-sandbox` |
| E3 | Upgrade keeps the command | state transition | electron | automated | test RPM 0.0.1 with the same scripts installed | the built RPM is installed over it | `rpm -q` shows the built version; `/usr/bin/pi-dashboard` resolves into `/opt/pi-dashboard` |
| E4 | Uninstall leaves no package files | state transition | electron | automated | installed RPM; file `~/.pi/keep` | package is removed | `/usr/bin/pi-dashboard` and `/opt/pi-dashboard` absent; `~/.pi/keep` present |
| E5 | Foreign command is not replaced | state transition | electron | automated | `/usr/bin/pi-dashboard` is a link to `/usr/lib/node_modules/x` | RPM is installed, then removed | the link target is the same after each step |
| E6 | No conflict with other Electron apps | EP | electron | automated | built RPM | files and dependencies are listed | no path under `/usr/lib/.build-id`; `libc.so.6(GLIBC_2.28)(64bit)` required; `libsecret-1.so.0()(64bit)` recommended |
| E7 | RPM build does not affect other artifacts | invariant | electron | automated | checksums of `.deb`, AppImage and `latest-linux*.yml` | RPM is built | checksums identical; metadata names no `.rpm` |
| E8 | Only signed RPMs are released | decision table | L1 | automated | `publish.yml`, `nightly.yml`, `_electron-build.yml` | contract test reads them | RPM build and policy are set only for stable tags with `RPM_SIGNING_POLICY`; `rpm-unsigned-*` and `signing-input-*` do not match `electron-*`; nightly sets neither |
| E9 | Opt-in signed RPM build; Concurrency cancellation per branch | decision table | L1 | automated | `ci-electron.yml`; RPM policy none or set, Windows policy none or set | contract test reads it | RPM policy: Linux legs only, no dependency cache, group ends in `-rpm-signing`; both set: refused |
| E10 | RPM downloads and install method | decision table | L1 | automated | release with both RPMs, with only x86_64, with none | sync rewrites the page | RPM rows and commands visible at that version; hidden; hidden. The dnf command contains `localpkg_gpgcheck=1` in all cases |
| E11 | RPM public key is served by the site | invariant | L1 | automated | `site/public/pi-dashboard-rpm.asc`, README, verification script | test computes the key's fingerprint | both texts contain that fingerprint |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Signature is missing or foreign | EP | electron | automated | unsigned RPM; RPM signed with another key; test-signed RPM under the release policy; swapped key file | verification script runs | non-zero exit in all four cases; exit 0 for the correctly signed RPM |
| X2 | RPM commands refuse an unsigned RPM | EP | electron | automated | unsigned RPM, test key imported; and signed RPM without the key | the published install command, with a local file, on Rocky 8, Rocky 10, Fedora and Leap 16 | non-zero exit and `rpm -q pi-dashboard` fails, in both cases |
| X3 | Signing is misconfigured | decision table | L1 | automated | policy unknown, `rpm-test-signing`, or token missing; stable tag | the check script in the `resolve` job runs | exit 1 and an error naming the variable; the job precedes `publish` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Supported RPM distributions | real environment | — | manual-only | signed RPM on Fedora and a RHEL-family desktop VM, SELinux enforcing | install and start from the menu | app opens, sandbox active, no SELinux denial logged [needs desktop VMs] |
| M2 | RPM app is not updated in-app | real environment | — | manual-only | older signed RPM installed while a newer release exists | "Check for updates…" and one scheduled check | dialog points to the releases page; `rpm -q` unchanged [needs a published newer release] |
| M3 | RPM downloads and install method; public key | real environment | — | manual-only | first release with RPMs; Fedora and Leap 16 | paste the published commands | key imports, app installs [needs the published release] |

## Coverage summary

- Requirements covered: 17/17
- Scenarios by class: edge 11 · perf 0 · frontend 0 · error 3 · manual 3
- Scenarios by level: L1 6 · L2 0 · L3 0 · electron 8
- Scenarios by disposition: automated 14 · manual-only 3

## New infra needed

- None beyond the container install script this change adds.
