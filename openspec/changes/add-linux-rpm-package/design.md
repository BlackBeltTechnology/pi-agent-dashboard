# Design

## Context

- `_electron-build.yml` runs Forge (`.deb`), then `electron-builder --prepackaged` (AppImage and `latest-linux*.yml`) on `ubuntu-latest` and `ubuntu-24.04-arm`. It uploads `packages/electron/out/make/**` as `electron-linux-<arch>` (`.github/workflows/_electron-build.yml:718-742`, `:1193`), and `publish.yml` attaches `electron-*/**/*` (`.github/workflows/publish.yml:910-911`).
- A spike repackaged the v0.13.0 arm64 `.deb` as an RPM with the installed electron-builder (26.18.0):

| Check | Result |
|---|---|
| Install, upgrade, erase with the custom scripts | Passed on Rocky 8/9/10, Fedora 45, Leap 15.6/16.0, Tumbleweed, Amazon Linux 2023, openEuler 24.03 |
| `/api/health` | Answered on all nine |
| Window under Xvfb | Opened on Rocky 8, Rocky 9, Fedora 45; not tried elsewhere |
| Unsigned RPM, default policy | Refused by all three openSUSE versions, accepted by the rest |
| Signed RPM, key imported | Accepted by all nine |
| Highest glibc symbol, both architectures | 2.28 |
| Size with `xz` / `gzip` | 203 MB / 314 MB |

- Not tried: an x64 RPM, SELinux enforcing, and the Chromium sandbox on a real machine.
- SignPath documents `<rpm-sign>` for its open source plan. It needs a signing policy with a GPG key, which is separate from the Windows X.509 certificate.

## Goals / Non-Goals

**Goals:** an unsigned or wrongly signed RPM never reaches a release; the RPM build cannot alter other artifacts.

**Non-Goals:** local RPM builds through `build-installer.sh`; installing into a user's home directory.

## Decisions

### D1. Separate RPM build

`electron-builder-rpm.yml` is used only for the RPM, after the AppImage step. It reads a copy of the packaged app and writes to `packages/electron/out/rpm/`, outside `out/make`. `publish: null` prevents `latest-linux*.yml` and the `package-type` file. The copy is deleted after the build to free disk space.

### D2. Package identity

`packageName` and `productName` are `pi-dashboard`, giving `/opt/pi-dashboard`. The shared `PI Dashboard` (`packages/electron/electron-builder.yml`) would put a space in the install path. The menu entry is set to `PI Dashboard` through `linux.desktop.entry.Name`, and the file name through `rpm.artifactName: PI-Dashboard-${version}-${arch}.${ext}`, which gives `x86_64` and `aarch64`. Without these, electron-builder would use the package name for both. The parity test checks all three.

### D3. Dependencies are library names

Library names resolve on every tested distribution, while package names differ. Each library below is written with the suffix `()(64bit)`, for example `libgtk-3.so.0()(64bit)`.

- Required: `libgtk-3.so.0`, `libnss3.so`, `libasound.so.2`, `libgbm.so.1`, `libatspi.so.0`, `libxkbcommon.so.0`, `libcups.so.2`, `xdg-utils`.
- glibc: `libc.so.6(GLIBC_2.28)(64bit)`, so older systems refuse the package instead of failing at launch.
- Recommended: `libsecret-1.so.0`, `libnotify.so.4`. electron-builder ignores `recommends` for RPMs (`node_modules/app-builder-lib/out/targets/FpmTarget.js:274`), so they are passed as `--rpm-tag` in the `fpm` option.
- Dropped from the defaults besides `libXScrnSaver`: `libXtst` and `libuuid`. The binaries do not link them, and the app started without adding them.

### D4. Own package scripts

RPM runs the old package's remove script after the new package's install script, so the default template deletes the command during an upgrade. Ours removes `/usr/bin/pi-dashboard` only when the script argument is `0` and the link points into `/opt/pi-dashboard`. The install script replaces only a missing link or its own, because the npm package can own the same path; it then prints a notice, and the menu entry still works. Our install script also sets `chrome-sandbox` to mode 4755, as the `.deb` ships it. It leaves out the default script's AppArmor profile, which exists for Ubuntu, and its menu database refresh, which RPM distributions do themselves. These settings go through the `fpm` option of `electron-builder-rpm.yml`. `--directories=/opt/pi-dashboard` makes the package own its directories. `_build_id_links none` removes the conflicting links.

### D5. Release signing key held by SignPath (durable)

**Context:** openSUSE refuses unsigned packages. Once users import a key, replacing it breaks their trust.

**Choice:** an RSA 4096 GPG key created in SignPath and used only for RPMs. SignPath generates and keeps the private key. The public key is committed and served at `https://pi-dashboard.dev/pi-dashboard-rpm.asc`, with its fingerprint in the README and pinned in the verification script, so replacing the key file alone fails the build. The key has no expiry date. If it is compromised, we revoke it in SignPath, publish a notice and a new key. The notice tells users to delete the old key (`sudo rpm -e gpg-pubkey-<id>`) and import the new one, because revoking it in SignPath does not remove it from their systems.

**Rejected:** a GPG key in GitHub secrets, because any workflow with secret access could copy it. Ed25519, because support on RHEL 8 is uncertain.

**Cost:** we depend on SignPath for the key. If it is lost, users must import a new one.

### D6. Signing flow

```mermaid
flowchart LR
  A[build RPM in out/rpm] --> B{policy set?}
  B -- no --> C[install tests] --> D[upload rpm-unsigned-arch]
  B -- yes --> E[upload signing-input] --> F[SignPath] --> G[verify signature]
  G --> H[install tests] --> I[move to out/make] --> J[electron-linux-arch]
```

- Input `build_rpm` (default off): set by `ci-electron.yml` always, and by `publish.yml` only together with the signing policy.
- Input `rpm_signing_policy`: empty, `rpm-test-signing` or `rpm-release-signing`. It is separate from the Windows input because the certificates become available at different times.
- `rpm-unsigned-linux-<arch>` takes the caller's name suffix and retention, like the existing artifacts. It and `signing-input-*` do not match the release glob.
- `ci-electron.yml`: an RPM policy starts an uncached job for the Linux legs only, in its own concurrency group (`-rpm-signing`), so neither plain builds nor Windows signing runs cancel it. Choosing an RPM and a Windows policy together is refused.
- The test key is committed under `.signpath/`. Packages signed in a `rpm-release-signing` rehearsal are real signed packages: the approver checks branch and commit, they carry a `-ci` version, and they stay workflow artifacts.
- A policy without a token fails the run. `publish.yml` checks this before npm publish and forwards only `rpm-release-signing`, for stable tags only.
- Verification imports only the expected public key into an empty RPM database and checks with `_pkgverify_level signature`. The output must end in `digests signatures OK` and name the pinned key. Plain `rpm --checksig` reports `digests OK` for an unsigned package (tested with rpm 4.18.2). The script must reject the unsigned input first.

### D7. Install tests

Each leg runs Rocky 8, Rocky 10, Fedora and Leap 16 containers on its own architecture: install, health, upgrade, erase. Rocky 8 and Fedora also check for a window under Xvfb. The upgrade starts from a small unsigned test RPM with a lower version and the same scripts, installed with checks off. The real package is then installed over it, so no second signed package is needed. Signed runs use the published install command with signature checks on, with a local file and the matching key in place of the two web addresses. They also prove that the command refuses the unsigned package. The real commands are run after the first release. The window check runs without `--no-sandbox`. Unsigned runs turn checks off explicitly, because openSUSE refuses unsigned packages.

### D8. Site shows RPMs only when a release has them

The RPM download rows and the RPM blocks of the Linux tab use the sync and hiding rules of `add-linux-install-methods`: they stay hidden until the latest release has an RPM for both architectures.

### D9. No in-app update

electron-updater's RPM path installs with `--nogpgcheck` (`node_modules/electron-updater/out/RpmUpdater.js`), so it stays off. Runtime updates through the overlay are unaffected, and `add-linux-install-methods` makes the manual check say how to update. Without `package-type` it is never selected (`node_modules/electron-updater/out/main.js:53-71`).

### D10. Install commands enforce the signature

`dnf install <file or URL>` accepts an unsigned RPM by default, even with our key imported (tested on Rocky 8, 9 and 10, Fedora 45 and Amazon Linux 2023). The published dnf command therefore passes `--setopt=localpkg_gpgcheck=1`, which refused unsigned and unknown-key packages. zypper refuses both by default (tested on Leap 16.0, non-interactive).

## Seams under test

- `electron-builder-rpm.yml`, through `build-config-parity.test.ts`: catches identity and isolation drift; misses package behaviour.
- The built RPM, through the container install script (new: no existing test installs an RPM): catches dependency, script and startup faults; misses SELinux, desktop integration and the real sandbox.
- Workflow files, through `publish-workflow-contract.test.ts` and `workflow-token-cache-contract.test.ts`: catches unsafe wiring; misses SignPath behaviour.
- The published key file, through a unit test (new: no key exists today): catches a fingerprint mismatch; misses the key held by SignPath.
- `sync-release.mjs` with a fixture release, through the test from `add-linux-install-methods`: catches missing or wrong links; misses page layout.

## Risks / Trade-offs

- [SignPath does not grant a release GPG key] → RPMs stay out of releases until D5 is decided again.
- [SignPath quota, 48 GiB a year] → RPMs add roughly 0.5 GB to the 0.8 GB used by a signed Windows run. About 35 signed releases a year still fit, assuming the same accounting.
- [Denied or late approval] → the Linux leg fails and no GitHub Release is created, while npm is already published. Re-run the failed leg.
- [Longer Linux legs] → the arm64 spike took 5 minutes for AppImage plus RPM with downloads; waiting for approval comes on top.
- [SELinux or sandbox fault containers cannot show] → check on Fedora and RHEL-family virtual machines before the policy is enabled.

## Migration Plan

1. Merge with `RPM_SIGNING_POLICY` unset. Releases and nightlies do not build RPMs.
2. Rehearse with `rpm-test-signing`.
3. Get the release GPG key from SignPath, publish the public key, rehearse with `rpm-release-signing`.
4. Check on virtual machines.
5. Set `RPM_SIGNING_POLICY=rpm-release-signing`. The next stable release carries RPMs and the site sync shows them.

Rollback: clear the variable. The next release carries no RPM and the sync hides the links.
