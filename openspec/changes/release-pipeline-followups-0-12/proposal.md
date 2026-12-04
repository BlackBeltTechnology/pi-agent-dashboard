# Proposal: release-pipeline-followups-0-12

## Why

Cutting v0.12.0 left three gaps, each verified against the published artifacts:

1. **Windows auto-update metadata collides.** The two Windows Electron legs (x64, arm64) each emit a `latest.yml`. `softprops/action-gh-release` dedups assets by basename, so either one silently wins or the asset-update API 404s:
   - v0.11.0 shipped a `latest.yml` whose `files[]` lists only `PI-Dashboard-Setup-0.11.0-arm64.exe`. x64 Windows clients auto-updating to 0.11.0 were offered the arm64 installer.
   - v0.12.0's `github-release` job (run 47328843408) failed with `Not Found … update-a-release-asset`, leaving the release a draft without `latest.yml`. The operator finished it by hand with an x64-only `latest.yml`, so Windows-on-ARM clients now update to the x64 build (runs under emulation).
   - electron-updater 6.8.9 reads one `latest.yml` for every Windows arch (`Provider.getChannelFilePrefix` returns `""` on win32), and `findFile(files, "exe")` picks the `.exe` whose URL contains `process.arch`, else the first one. A merged `files[]` listing both installers therefore serves each arch its own build: the same fix the macOS legs already have (`scripts/merge-latest-mac.py`).
2. **A release finished by hand cannot be announced.** `discord-announce` runs only inside `publish.yml`, gated on `github-release` succeeding, and the webhook lives in the `DISCORD_RELEASE_WEBHOOK` repo secret. After the manual v0.12.0 recovery nothing could post the announcement; no other workflow can.
3. **The npm server lacks a shipped fix.** npm 0.12.0 was published by run 47285399514 while the `v0.12.0` tag pointed at `0e90a255b`. The tag was then moved twice (to `a16d6a396` for the gateway socket-unbind fix, then to `a97b44aeb` for the Windows bash-gate fix) and the Electron builds came from that later commit. npm skipped re-publishing an existing version, so `@blackbelt-technology/pi-dashboard-server@0.12.0` lacks the socket-unbind fix (identity `dev:ino:ctimeNs`, so unbind never deletes a replacement socket that reused the inode). The Electron builds include it.

## What Changes

- **Correct the v0.12.0 Windows metadata first** (operator step, before any code lands): replace the hand-made x64-only `latest.yml` on the published v0.12.0 Release with a merged one listing both installers, x64 first. This narrows the window in which Windows-on-ARM clients switch to the x64 build. Rollback copy kept under the same asset name; steps recorded in the runbook.
- **Merge Windows update metadata** in `publish.yml` `github-release`, before the upload: every `latest.yml` under `electron-win32-*` collapses into one file whose `files[]` lists every Windows installer, x64 first (the arch-neutral fallback: Windows on ARM runs x64, x64 cannot run arm64). The duplicates are deleted, so a single `latest.yml` uploads.
  - `scripts/merge-latest-mac.py` becomes the platform-aware `scripts/merge-latest-yml.py`. Windows entries get a deterministic order (x64 before arm64, root keys from the x64 leg); macOS output stays byte-for-byte as today, including its `minimumSystemVersion` agreement check.
  - The same script gains a `--verify` mode, run as its own step: the merged `latest.yml` must list exactly the Windows installers present, each with matching sha512 and size, carry the release `version`, be x64-first, and have root `path`/`sha512` equal to the first entry. A mismatch fails `github-release` before the upload, so no GitHub Release (and no auto-update metadata) goes public. npm is already published by then: `latest.yml` only exists after the Electron builds, which run after `publish`.
- **Manual re-announce workflow:** new `.github/workflows/announce-release.yml`, `workflow_dispatch` only, input `tag`. It validates the tag format, refuses a release that is a draft, a prerelease or not visible, and posts through the existing `scripts/discord-release-announce.mjs` with the same message format and no-mention guarantee. Unlike the in-pipeline job it is not best-effort: a Discord failure turns the dispatched run red. The webhook never appears in logs or command lines.
- **Announce v0.12.0** with that workflow as soon as it is on `develop`.
- **Patch release 0.12.1** from a `release/v0.12.1` branch cut from `release/v0.12.0` (tip `a97b44aeb` = tag `v0.12.0`, so #1253 stays out). It carries the socket-unbind fix (already on that branch, unpublished on npm) plus this change's pipeline commits cherry-picked from `develop`. The `release-cut` flow is adapted to the branch (see design D6). The 0.12.1 Release must pass `github-release` without hand work, which proves the merge in production.
- **Runbook:** `.pi/skills/ci-troubleshoot/references/release-pipeline.md` gains the recovery steps used for v0.12.0 (finish a draft release, run `assert-runtime-release.mjs`, dispatch `sync-release-version.yml` then `deploy-site.yml`, re-announce with the new workflow, correct a release's update metadata).

Not in scope: macOS in-app updates (found during review: electron-updater's `MacUpdater` requires a `.zip` entry, and releases ship DMG-only `latest-mac.yml`; needs its own change), the intermittent macOS-Intel Electron launch-smoke stall (300 s without `/api/health`, passed on re-run; separate investigation), v0.11.0's published metadata (no longer served: clients query the latest release), and the `migrate-budget-assertions` work (the develop `budget-assertions` failures seen during the release no longer reproduce: 43/43 pass on `c20200763`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ci-cd-pipeline`: "Update-metadata files attached to GitHub Release" gains a Windows merge scenario (one `latest.yml`, every installer in `files[]`, x64 first) and a merged-metadata verification scenario. The new `announce-release.yml` job is release-privileged under the existing general rule (it references a non-`GITHUB_TOKEN` secret), so that requirement needs no delta.
- `electron-build-pipeline`: "Update-metadata uploaded with installers in the same release" changes its Windows scenario from one NSIS `.exe` to both arch installers plus a single `latest.yml` referencing both, matching its macOS scenario.
- `release-notes`: ADDED requirement for a manual, dispatch-only Discord re-announce of an already-published release.

## Impact

- **Workflows:** `.github/workflows/publish.yml` (`github-release` steps), new `.github/workflows/announce-release.yml`, their `.github/workflows/AGENTS.md` / `publish.yml.AGENTS.md` rows.
- **Docs:** `docs/release-process.md` (Windows metadata merge, `announce-release.yml`, finishing a release by hand).
- **Scripts:** `scripts/merge-latest-mac.py` → `scripts/merge-latest-yml.py` (macOS + Windows, `--verify`), its test renamed to `scripts/__tests__/merge-latest-yml.test.mjs` and extended, `scripts/AGENTS.md` rows and sidecars.
- **Contract tests:** `packages/shared/src/__tests__/publish-workflow-contract.test.ts` (merge + verify steps), new `packages/shared/src/__tests__/announce-release-workflow-contract.test.ts` (exact permissions, trigger, injection guard). `workflow-token-cache-contract.test.ts` covers the new workflow only through its general default-scope and no-cache rules; `no-bash-on-windows.test.ts` parses a fixed file list and does not apply (the job runs on Ubuntu).
- **Release state:** v0.12.0 `latest.yml` replaced on the published Release (rollback: re-upload the saved copy with `gh release upload --clobber`); a v0.12.1 tag, npm publish of every workspace at 0.12.1 and a GitHub Release (rollback: the `release-revoke` skill).
- **Clients:** no app code changes. New x64 and arm64 Windows installs get their own installer from the corrected v0.12.0 onward. Windows-on-ARM clients that auto-updated to v0.12.0 before the correction now run the x64 build and keep receiving x64 (their `process.arch` is `x64`); they recover by installing the arm64 build once by hand (design Risks).

## Discipline Skills

- `security-hardening`: `announce-release.yml` reads a repo secret and takes a free-text `workflow_dispatch` input; the tag must reach the shell through `env` only and be validated before use.
- `doubt-driven-review`: replacing an asset on a published Release and cutting 0.12.1 are irreversible for clients that already fetched the metadata; check the merged file against electron-updater's `findFile` before either step.
- `review-code`: before committing the workflow and script changes.
