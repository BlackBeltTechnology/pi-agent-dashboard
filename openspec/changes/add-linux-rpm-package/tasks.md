# Tasks

## 1. RPM package

Blocked by: none

- [ ] 1.1 Extend `packages/electron/src/__tests__/build-config-parity.test.ts` (seam: config): committed `electron-builder-rpm.yml` · parity test reads it · identity, menu name, file name, `publish: null`, output `out/rpm`, no `libXScrnSaver` as listed in the plan (test-plan #E1). Exemplar: the same file. Verify it fails first
- [ ] 1.2 Add `packages/electron/electron-builder-rpm.yml` and the install and remove scripts per D2 to D4. Verify 1.1 passes
- [ ] 1.3 Add `packages/electron/scripts/build-rpm.sh`: copy the packaged app, build, delete the copy. Verify it writes one RPM to `out/rpm` and leaves `out/make` unchanged
- [ ] 1.4 Add directory index rows for the new files. Verify with the repository's index check

## 2. CI build and install tests without signing

Blocked by: 1

- [ ] 2.1 Extend `packages/shared/src/__tests__/publish-workflow-contract.test.ts` (seam: workflow files): `publish.yml`, `nightly.yml`, `_electron-build.yml` · contract test reads them · RPM build and policy only for stable tags with the variable, unsigned names outside the release glob, nightly sets neither (test-plan #E8). Exemplar: the same file. Verify it fails first
- [ ] 2.2 Add the `build_rpm` input, the `rpm` apt package, the RPM step after the AppImage and the `rpm-unsigned-linux-<arch>` upload to `.github/workflows/_electron-build.yml`. Set the input in `ci-electron.yml` only. Verify the parts of 2.1 that do not concern signing pass
- [ ] 2.3 In `_electron-build.yml` (seam: built RPM): built RPM · files and dependencies listed · no `/usr/lib/.build-id`, glibc 2.28 required, `libsecret` recommended (test-plan #E6). Verify it fails on an RPM built with the default config
- [ ] 2.4 In `_electron-build.yml` (seam: built RPM): checksums of `.deb`, AppImage, `latest-linux*.yml` · RPM is built · identical, and no `.rpm` in the metadata (test-plan #E7). Verify it fails when the RPM config writes to `out/make`
- [ ] 2.5 Add the container install script, called from `_electron-build.yml` (seam: built RPM): RPM containers · install and start as non-root · `/api/health` 200 within 90 s, window on Rocky 8 and Fedora without `--no-sandbox` (test-plan #E2). Exemplar: step "Smoke the AppImage on Ubuntu 22.04 (glibc floor)". Verify it is green on both architectures
- [ ] 2.6 Same script (seam: built RPM): test RPM 0.0.1 installed · built RPM installed over it · new version, command resolves into `/opt/pi-dashboard` (test-plan #E3). Exemplar: task 2.5. Verify it fails with electron-builder's default scripts
- [ ] 2.7 Same script (seam: built RPM): installed RPM and `~/.pi/keep` · removed · command and install directory gone, file kept (test-plan #E4). Exemplar: task 2.5. Verify it fails without `--directories`
- [ ] 2.8 Same script (seam: built RPM): `/usr/bin/pi-dashboard` links elsewhere · RPM installed, then removed · link target unchanged (test-plan #E5). Exemplar: task 2.5. Verify it fails without the link check

## 3. Signing

Blocked by: 2, and the merge of `windows-authenticode-signing`

- [ ] 3.1 (Robert) Ask SignPath whether the Foundation plan includes an RSA 4096 GPG release key for RPMs. Done when the answer is recorded in design.md
- [ ] 3.2 (Robert) Create the test GPG key, the `rpm-test-signing` policy and the `linux-rpm` artifact configuration in SignPath. Verify they appear as valid
- [ ] 3.3 Add `.signpath/linux-rpm.xml` and the test public key. Verify the XML matches SignPath
- [ ] 3.4 Self-test in `_electron-build.yml` (seam: built RPM): unsigned, foreign-signed, test-signed under the release policy, swapped key file · verification script runs · non-zero each time, 0 for the right one (test-plan #X1). Exemplar: step "Self-test the signature verifier" in `windows-authenticode-signing`. Verify it fails with plain `rpm --checksig`
- [ ] 3.5 Add `packages/electron/scripts/verify-rpm-signature.sh` per D6, with the test key pinned. Verify 3.4 passes
- [ ] 3.6 Extend `packages/shared/src/__tests__/workflow-token-cache-contract.test.ts` (seam: workflow files): `ci-electron.yml`, both policies none or set · contract test reads it · RPM policy means Linux legs, no cache, own group; both set is refused (test-plan #E9). Exemplar: the same file. Verify it fails first
- [ ] 3.7 Add `packages/shared/src/__tests__/publish-workflow-rpm-signing.test.ts` (seam: workflow files): unknown policy, test policy, missing token · check script runs · exit 1 naming the variable, before `publish` (test-plan #X3). Exemplar: `packages/shared/src/__tests__/publish-workflow-macos-signing.test.ts`. Verify it fails first
- [ ] 3.8 Add the signing steps to `_electron-build.yml`, the check and inputs to `publish.yml`, and the rehearsal job to `ci-electron.yml`. Verify 2.1, 3.6 and 3.7 pass
- [ ] 3.9 Extend the container install script in `_electron-build.yml` (seam: built RPM): unsigned RPM with the key, signed RPM without it · published command with a local file · refused in all four RPM containers (test-plan #X2). Exemplar: task 2.5. Verify it fails for dnf without `localpkg_gpgcheck=1`
- [ ] 3.10 Rehearse with `rpm-test-signing` on both architectures. Verify the downloaded RPMs independently

## 4. Site and README

Blocked by: 1, and the merge of `add-linux-install-methods`

- [ ] 4.1 Extend `packages/shared/src/__tests__/site-sync-release.test.ts` (seam: sync script): release with both RPMs, one, none · sync · visible at that version, hidden, hidden, and the dnf command checks signatures (test-plan #E10). Exemplar: the same file. Verify it fails first
- [ ] 4.2 Add the RPM rows to the Linux card and the RPM blocks to the Linux tab in `site/index.html` as in the mockup `linux-tab.html`, and extend `sync-release.mjs`. Verify 4.1 passes, and both states in a browser at phone and desktop width
- [ ] 4.3 Update the README: download table, supported systems, CI matrix, and RPMs in the code signing policy, all worded "from the first release that lists an RPM", with a link to the Linux tab. Verify it contains no key address or install command
- [ ] 4.4 Delegate the RPM additions in `docs/release-process.md` and `docs/electron-build-methods.md` to DocScribe, and update the release-cut skill's asset list. Verify artifact names against a CI run

## 5. User documentation

Blocked by: 1, and the merge of `add-linux-install-methods`

- [ ] 5.1 Update `packages/docs-site/src/content/docs/getting-started/desktop-app.mdx`: RPM install "when the latest release lists an RPM", and that it does not update itself. Verify the docs-site build, `check-frames` and `check-inventory` pass
- [ ] 5.2 Delegate the catalog line for the RPM package in `docs/user-features.md` to DocScribe and map it in `user-features-map.json`. Verify `check-inventory` passes

## 6. Enable releases

Blocked by: 3, 4, 5

- [ ] 6.1 Run `doubt-driven-review` on the release key and its publication. Verify its findings are resolved
- [ ] 6.2 (Robert) Create the release GPG key and the `rpm-release-signing` policy with manual approval and origin verification. Verify the policy is valid
- [ ] 6.3 Add `packages/shared/src/__tests__/rpm-public-key.test.ts` (seam: published key file): key file, README, verification script · fingerprint computed · both texts contain it (test-plan #E11). Exemplar: `packages/shared/src/__tests__/site-seo-contract.test.ts`. Verify it fails first
- [ ] 6.4 Commit the public key to `site/public/pi-dashboard-rpm.asc`, and put its fingerprint in the README and in `verify-rpm-signature.sh` as the only key accepted for `rpm-release-signing`. Verify 6.3 passes and the fingerprint matches SignPath
- [ ] 6.5 Rehearse with `rpm-release-signing`. Verify both RPMs against the committed key
- [ ] 6.6 Signed RPM on Fedora and a RHEL-family desktop VM with SELinux enforcing · install, start from the menu · app opens, sandbox active, no denials (test-plan #M1, test-plan: manual-only)
- [ ] 6.7 Delegate promotion of decision D5 into `docs/release-process.md` to DocScribe. Verify it names the key, its holder and the replacement procedure
- [ ] 6.8 (Robert) Set `RPM_SIGNING_POLICY=rpm-release-signing`. Verify the variable is set
- [ ] 6.9 First release with RPMs, Fedora and Leap 16 · paste the published commands · key imports, app installs (test-plan #M3, test-plan: manual-only)
- [ ] 6.10 Older RPM installed, newer release exists · manual and scheduled check · dialog points to the releases page, package unchanged (test-plan #M2, test-plan: manual-only)

## Workflow follow-up

- Propose the dnf/zypper repository as a separate change.
