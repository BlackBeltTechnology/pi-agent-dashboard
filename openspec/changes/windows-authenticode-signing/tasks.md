# Tasks — windows-authenticode-signing

## 1. Account setup (Robert)

- [x] 1.1 Accept the SignPath invitation (API: user active, not pending)
- [x] 1.2 Confirm the CI user's email address (API: address confirmed)
- [x] 1.3 Create an API token for the `CI builds` user. The existing token belongs to Robert's administrator account and must not be used in CI
- [ ] 1.4 Store it as the GitHub Actions secret `SIGNPATH_API_TOKEN`, after Robert's go-ahead
- [ ] 1.5 Confirm MFA on GitHub and SignPath for every team member

## 2. PE metadata

- [ ] 2.1 Update the version tests first: a plain version gives `appVersion` `X.Y.Z`, a prerelease keeps four integers
- [ ] 2.2 Set the Windows `appVersion` and `win32metadata.ProductName` in `packages/electron/forge.config.ts`

## 3. Scripts

- [ ] 3.1 Add `packages/electron/scripts/rebuild-blockmap.mjs` with a fixture test: block sizes add up to the file size, and changed input gives changed checksums
- [ ] 3.2 Add `packages/electron/scripts/verify-windows-signatures.ps1` per design D7

## 4. SignPath configuration

- [ ] 4.1 Write `.signpath/windows-app.xml` and `.signpath/windows-installer.xml` with name and version restrictions
- [ ] 4.2 Create both artifact configurations in the SignPath project

## 5. Workflows

- [ ] 5.1 Write the contract test first (`packages/shared/src/__tests__/publish-workflow-windows-signing.test.ts`): step order, gating, artifact names, pinned action, nightly unsigned, only stable releases signed
- [ ] 5.2 Add the input, the secret and the two signing stages to `_electron-build.yml`
- [ ] 5.3 Add blockmap regeneration, `latest.yml` refresh and verification to `_electron-build.yml`
- [ ] 5.4 Pass the policy from `publish.yml` and add the early check in `resolve`
- [ ] 5.5 Add the `windows_signing` input and the `build-signed` job to `ci-electron.yml`; keep `workflow-token-cache-contract.test.ts` green
- [ ] 5.6 Run the full test suite

## 6. Documentation

- [ ] 6.1 Add the "Code signing policy" section to `README.md`: attribution, roles, privacy statement. Robert reviews the wording
- [ ] 6.2 Add a Windows signing section to `docs/release-process.md`: approvals, timeout, re-run, rollback (via DocScribe)
- [ ] 6.3 Correct the signing statements in `docs/electron-build-methods.md` (via DocScribe)
- [ ] 6.4 Update the `*.AGENTS.md` records of the changed files and `CHANGELOG.md`

## 7. Test-signed rehearsal

- [ ] 7.1 Push the branch, after Robert's review, and dispatch `ci-electron.yml` with `windows_signing: test-signing`
- [ ] 7.2 Check both architectures: signatures, ZIP content, blockmap, `latest.yml`, and the x64 install smoke test
- [ ] 7.3 Email SignPath that the setup is ready for review, after Robert approves the text

## 8. Production (after the certificate is active)

- [ ] 8.1 Rehearse once with `release-signing`, including the approvals
- [ ] 8.2 Rewrite the unsigned-binary notes in `.github/release-notes-footer.md`, `README.md` and `site/index.html` together with the first signed release, and then set `WINDOWS_SIGNING_POLICY=release-signing`
- [ ] 8.3 After the first signed release, install it on a clean Windows machine and update to it from the previous version
