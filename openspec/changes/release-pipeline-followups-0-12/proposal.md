# Proposal: release-pipeline-followups-0-12

## Why

Cutting v0.12.0 left three gaps, each verified against the published artifacts:

1. **Windows auto-update metadata collides.** The two Windows Electron legs (x64, arm64) each emit a `latest.yml`. `softprops/action-gh-release` dedups assets by basename, so either one silently wins or the asset-update API 404s:
   - v0.11.0 shipped a `latest.yml` whose `files[]` lists only `PI-Dashboard-Setup-0.11.0-arm64.exe`. x64 Windows clients auto-updating to 0.11.0 were offered the arm64 installer.
   - v0.12.0's `github-release` job failed with `Not Found … update-a-release-asset`, leaving the release a draft without `latest.yml`. The operator finished it by hand with an x64-only `latest.yml`, so Windows-on-ARM clients now update to the x64 build (runs under emulation).
   - electron-updater 6.8.9 reads one `latest.yml` for every Windows arch (`Provider.getChannelFilePrefix` returns `""` on win32), and `findFile(files, "exe")` picks the `.exe` whose URL contains `process.arch`, else the first one. A merged `files[]` listing both installers therefore serves each arch its own build: the same fix the macOS legs already have (`scripts/merge-latest-mac.py`).
2. **A release finished by hand cannot be announced.** `discord-announce` runs only inside `publish.yml`, gated on `github-release` succeeding, and the webhook lives in the `DISCORD_RELEASE_WEBHOOK` repo secret. After the manual v0.12.0 recovery nothing could post the announcement; no other workflow can.
3. **The npm server lacks a shipped fix.** `@blackbelt-technology/pi-dashboard-server@0.12.0` was published from `0e90a255b`, before the gateway socket-unbind fix (`a16d6a396`: identity `dev:ino:ctimeNs`, so unbind never deletes a replacement socket that reused the inode). The v0.12.0 Electron builds include it; npm users do not.

## What Changes

- **Merge Windows update metadata** in `publish.yml` `github-release`, before the upload: every `latest.yml` found under `electron-win32-*` collapses into one file whose `files[]` lists every Windows installer, x64 first (the arch-neutral fallback: Windows on ARM runs x64, x64 cannot run arm64). The duplicates are deleted, so a single `latest.yml` uploads.
  - The merge reuses `scripts/merge-latest-mac.py`, generalised into a platform-aware `scripts/merge-latest-yml.py` with a deterministic order (x64 before arm64). macOS keeps its `minimumSystemVersion` agreement check.
  - A new assertion step fails the job unless the merged `latest.yml` lists exactly one `.exe` per Windows installer present in the artifacts.
- **Manual re-announce workflow:** new `.github/workflows/announce-release.yml`, `workflow_dispatch` only, input `tag`. It validates the tag format, refuses a draft or prerelease release, and posts through the existing `scripts/discord-release-announce.mjs` with the same no-mention, best-effort and secret-handling guarantees as `discord-announce`.
- **Correct the v0.12.0 Windows metadata now:** replace the hand-made x64-only `latest.yml` on the published v0.12.0 Release with a merged one listing both installers (one-off operator step, recorded in the runbook).
- **Patch release 0.12.1** from a `release/v0.12.1` branch cut from `release/v0.12.0` (the v0.12.0 tag commit `a97b44aeb`, so #1253 stays out). It carries the socket-unbind fix (already on that branch, unpublished on npm) plus this change's pipeline commits cherry-picked from `develop`. The 0.12.1 Release must pass `github-release` without hand work, which proves the merge in production.
- **Runbook:** `.pi/skills/ci-troubleshoot/references/release-pipeline.md` gains the recovery steps used for v0.12.0 (finish a draft release, run `assert-runtime-release.mjs`, dispatch `sync-release-version.yml` then `deploy-site.yml`, re-announce with the new workflow).

Not in scope: the intermittent macOS-Intel Electron launch-smoke stall (300 s without `/api/health`, passed on re-run; separate investigation), and the `migrate-budget-assertions` work (the develop `budget-assertions` failures seen during the release no longer reproduce: 43/43 pass on `c20200763`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ci-cd-pipeline`: "Update-metadata files attached to GitHub Release" gains a Windows merge scenario (one `latest.yml`, every installer in `files[]`, x64 first) and a merged-metadata coverage check. (The new `announce-release.yml` job is release-privileged under the existing general rule, since it references a non-`GITHUB_TOKEN` secret; that requirement needs no delta.)
- `release-notes`: ADDED requirement for a manual, dispatch-only Discord re-announce of an already-published release.

## Impact

- **Workflows:** `.github/workflows/publish.yml` (`github-release` steps), new `.github/workflows/announce-release.yml`.
- **Scripts:** `scripts/merge-latest-mac.py` → `scripts/merge-latest-yml.py` (macOS + Windows), its test `scripts/__tests__/merge-latest-mac.test.mjs` (renamed and extended), `scripts/AGENTS.md` rows.
- **Contract tests:** `packages/shared/src/__tests__/publish-workflow-contract.test.ts` (merge + coverage steps), the workflow-token-cache, explicit-permissions and no-bash-on-Windows lint tests cover the new workflow.
- **Release state:** v0.12.0 `latest.yml` replaced on the published Release; a v0.12.1 tag, npm publish of every workspace at 0.12.1 and a GitHub Release. Rollback for the asset swap: re-upload the saved x64-only file with `gh release upload --clobber`. Rollback for 0.12.1: the `release-revoke` skill.
- **Clients:** no app code changes. Windows x64 and arm64 clients each receive their own installer from 0.12.1 on (and from v0.12.0 once its asset is replaced).

## Discipline Skills

- `security-hardening`: `announce-release.yml` reads a repo secret and takes a free-text `workflow_dispatch` input; the tag must reach the shell through `env` only and be validated before use.
- `doubt-driven-review`: replacing an asset on a published Release and cutting 0.12.1 are irreversible for clients that already fetched the metadata; check the merged file against electron-updater's `findFile` before either step.
- `review-code`: before committing the workflow and script changes.
