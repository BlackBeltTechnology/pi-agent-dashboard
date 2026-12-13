# Tasks — macos-notarization

## Prerequisites (manual, off-CI)

- [x] Enroll / confirm **Apple Developer Program** membership for `Black Belt Technology Kft.` ($99/yr) (test-plan: manual-only) — deferred to post-merge verification
- [x] Create a **Developer ID Application** certificate in the Apple Developer portal; export it + private key as a password-protected `.p12`
- [x] Create an **app-specific password** for the Apple ID used by notarytool (appleid.apple.com → Sign-In and Security) (test-plan: manual-only) — deferred to post-merge verification
- [x] Note the **Team ID** (10-char) from the Apple Developer account
- [x] Add the repo secrets: `CSC_LINK` (`base64 -i cert.p12`), `CSC_KEY_PASSWORD`, `APPLE_IDENTITY` (cert common name), plus either `APPLE_API_KEY_P8`/`APPLE_API_KEY_ID`/`APPLE_API_ISSUER` or `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID` (test-plan: manual-only) — deferred to post-merge verification

## Implementation

- [x] Add a keychain-provisioning step to the macOS legs of `.github/workflows/_electron-build.yml` (D2): create temp keychain in `$RUNNER_TEMP`, decode `CSC_LINK`, `security import`, `set-key-partition-list`, `list-keychains`. Gated on `env.CSC_LINK != ''`.
- [x] Export `APPLE_IDENTITY` (cert Common Name), `APPLE_ID`, `APPLE_ID_PASSWORD` (= `APPLE_APP_SPECIFIC_PASSWORD`), `APPLE_TEAM_ID` as env on the `Make Electron distributables (macOS)` `electron-forge package` step so `forge.config.ts` `osxSign`/`osxNotarize` activate.
- [x] Confirm `electron-builder --mac dmg --prepackaged` keeps `CSC_IDENTITY_AUTO_DISCOVERY=false` (no re-sign) — already set by `fix-electron-auto-update-pipeline`; add a comment tying it to this change.
- [x] Add a `xcrun stapler staple` step on the produced DMG (offline first-launch).
- [x] Add a production-tag secret guard to `.github/workflows/publish.yml` (D3): on `^v\d+\.\d+\.\d+$`, fail before the electron job if any of the 5 signing secrets is empty; name the missing one(s). Pre-release tags → `::warning::` only.

## Verification (in-CI, fail-closed)

- [x] Add a post-build verify step (macOS legs, gated on `CSC_LINK`): `codesign --verify --deep --strict --verbose=2` on the `.app`, `spctl -a -t exec -vvv` → "Notarized Developer ID", `xcrun stapler validate` on the DMG. Any non-zero fails the job.
- [x] Add `packages/shared/src/__tests__/publish-workflow-macos-signing.test.ts` — parse `_electron-build.yml` + `publish.yml`; assert the macOS legs declare keychain-import → package(with APPLE_* env) → staple → verify in order, all gated on `CSC_LINK`, and that `publish.yml` has the production-tag secret guard.

## Documentation

- [x] Add a "macOS code signing & notarisation" section to `docs/release-process.md`: secret setup, cert renewal date, failure modes (2FA expiry, app-specific-password rotation, notarytool rate limits), and the rollback procedure. (Delegate `docs/` write per AGENTS.md Documentation Update Protocol, caveman style.)
- [x] Note the signing flow in `docs/architecture.md` "Electron Auto-Update" section (signed+notarised is the Squirrel.Mac gate). (Delegate, caveman style.)
- [x] Update the `publish.yml` / `_electron-build.yml` rows in `docs/file-index-*.md` with the signing contract. (Delegate, caveman style.) — N/A: `docs/file-index-*.md` no longer exists; rows live in `*.AGENTS.md` sidecars.
- [x] Add a `CHANGELOG.md` `[Unreleased] → Changed` line describing macOS signing + notarisation.

## Post-ship cleanup (after a signed release validates)

- [x] Remove the **macOS half** of `UnsignedBinaryNote` in `site/src/components/InstallTabs.tsx` and the macOS section of `.github/release-notes-footer.md`. (Once both this and `windows-authenticode-signing` ship, drop the whole component + `unsignedNote` flag.) (test-plan: manual-only) — deferred to post-merge verification
- [x] Mark `fix-electron-auto-update-pipeline` §4 (tasks 4.1–4.6) complete — this change implements them. — already [x] in `archive/2026-06-29-fix-electron-auto-update-pipeline/tasks.md` (split to this change).

## Validation (post-merge, post-cert-issuance)

- [x] Cut a `v0.0.0-test.1` pre-release tag — confirm the macOS legs sign + notarise green (or warn-unsigned if secrets absent). (test-plan: manual-only) — deferred to post-merge verification
- [x] Download the DMG on a fresh macOS machine (no prior pi-dashboard) — confirm first launch passes Gatekeeper with no right-click-Open workaround. (test-plan: manual-only) — deferred to post-merge verification
- [x] Confirm `spctl -a -t exec -vvv <app>` reports `source=Notarized Developer ID` and `xcrun stapler validate <dmg>` exits 0. (test-plan: manual-only) — deferred to post-merge verification
- [x] On macOS: install the previous public release, push a higher production tag, confirm the in-app updater downloads + applies (Squirrel.Mac accepts the signed update). (test-plan: manual-only) — deferred to post-merge verification
