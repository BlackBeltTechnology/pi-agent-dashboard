# Release Pipeline: `publish.yml`

`publish.yml` gates public release mutation behind tests and standalone installation smoke.

```mermaid
flowchart LR
  resolve[resolve] --> checks[ci-checks]
  resolve --> smoke[smoke via _smoke.yml]
  checks --> tag[tag-and-push]
  smoke --> tag
  tag --> publish[publish]
  publish --> electron[electron via _electron-build.yml]
  electron --> release[github-release]
```

## Entry paths

- **Tag push:** `resolve` reads the `v*` tag. `tag-and-push` is skipped. `publish.if` accepts the skip only when `ci-checks` and `smoke` pass.
- **Manual dispatch:** `resolve` validates the version input. After both gates pass, `tag-and-push` updates workspace versions and cross-package ranges, regenerates and verifies the lockfile, promotes the changelog, commits, tags, and pushes.

## Jobs

### `resolve`

Computes `version`, `tag`, prerelease state, and the exact ref. It has no release side effects.

### `ci-checks`

Runs `pnpm install --frozen-lockfile`, `pnpm run lint`, `pnpm test` and `pnpm run build` on Node 26. `pnpm test` collects the full unit suite except the budget lane (`*.budget.test.*` needs `RUN_BUDGET_TESTS=1`, which the release path never sets; pinned by release-gate clause 6 in `publish-workflow-contract.test.ts`). A failure prevents tagging and publishing. The scheduled `nightly-tests.yml` (03:00 UTC, issue label `nightly-tests`) runs the same suite plus the budget lane on `develop`; the scheduled `nightly.yml` (04:13 UTC, issue label `nightly`) rehearses publish, install smoke and the Electron matrix. Neither runs on the commit `tag-and-push` creates.

### `smoke`

Calls `_smoke.yml` against the resolved ref. The reusable workflow runs the standalone installation matrix without public release mutation.

### `tag-and-push`

Runs only for manual dispatch after both gates pass. It creates the release commit and tag. Tag-push entry skips this job.

### `publish`

Needs `resolve`, `ci-checks`, `smoke`, and `tag-and-push`. It accepts `tag-and-push` as `success` for dispatch or `skipped` for tag push. Packages publish in dependency order; already-published versions are skipped.

### `electron`

Needs `[resolve, publish]` and calls `_electron-build.yml`. Do not remove the publish dependency: the bundled server installs the just-published `@blackbelt-technology/*` packages.

#### `_electron-build.yml` inputs

| Input | Meaning |
|---|---|
| `version` | SemVer string applied to every workspace |
| `ref` | Exact Git ref to check out |
| `legs` | `all`; one platform (`darwin`, `linux`, `win32`); or a comma-list such as `darwin-arm64,linux-x64` |
| `source_only_bundle` | When `true`, pass `--source-only` to `bundle-server.mjs`, skip host-side `npm install`, and resolve `@blackbelt-technology/*` from workspace source. This supports unpublished dev versions. Current release and on-demand installer callers use `false` to produce runnable bundles. |
| `artifact_retention_days` | Artifact retention; normally 14 for CI and 90 for release |
| `artifact_name_suffix` | Optional suffix, commonly a short SHA for CI traceability |
| `registry_url` | Optional loopback Verdaccio URL for the nightly publish-install-bundle round-trip |

### `runtime-asset`

Calls `_runtime-asset.yml` (`on: workflow_call`; inputs `ref`, `version`, `registry_url` default `''`). That file holds the only runtime-asset matrix (`RUNTIME_ASSET_TARGETS`): darwin-arm64 `macos-latest`, darwin-x64 `macos-15-intel`, linux-x64 `ubuntu-latest`, linux-arm64 `ubuntu-24.04-arm`, win32-x64 `windows-latest`.

- **Release mode** (empty `registry_url`, called by `publish.yml`): checkout, `pnpm install --frozen-lockfile --ignore-scripts`, `node --import tsx scripts/build-runtime-asset.mjs`, upload `electron-runtime-<platform>-<arch>`.
- **Rehearsal mode** (called by `nightly.yml` job `runtime-asset` with `ref: github.sha`, `registry_url: http://localhost:4873`): needs `resolve` only (not `verify-publish`), listed in `report.needs`. Publishes the nightly version to loopback Verdaccio from a second checkout `pub/` (own pnpm store `$RUNNER_TEMP/pnpm-store-pub`), then runs the same install+build in the pristine root against loopback. No upload.
- No dependency cache in either mode. `MACOSX_DEPLOYMENT_TARGET=13.0` exported on the asset build.
- Windows `tar` path (GNU tar, `scripts/build-runtime-asset.mjs:47-53`) is covered by the nightly win32-x64 leg.
- Rehearsal gaps (design D2): `pub/` tree differs on purpose (bumped versions, regenerated lock) and never feeds the asset build; runtime lock resolves from Verdaccio URLs, not npmjs; tree is `develop` `github.sha`, not a tag; `EXDEV` copy fallback (`scripts/build-runtime-asset.mjs:119-130`) NOT exercised (no cross-device rename seen); asset has no post-build minos check.

### `github-release`

Needs the completed publish and Electron artifacts, then creates the GitHub Release.

## Common failures

| Literal symptom | Job | Cause | Action |
|---|---|---|---|
| `CHANGELOG.md already contains a section for X.Y.Z` | `tag-and-push` | Version was already promoted | Choose a new version or revert the prior release commit |
| `Could not find '## [Unreleased]' heading` | `tag-and-push` | Changelog structure is incomplete | Restore the `## [Unreleased]` heading |
| `verify-lockfile-versions.mjs` exits non-zero | `tag-and-push` | Workspace versions and cross-package ranges differ | Run `scripts/sync-versions.js`, regenerate the lockfile, and verify again |
| `git push` fails | `tag-and-push` | Branch protection or token permissions reject the release commit/tag | Repair the workflow's push authority; do not bypass the gate |
| npm publish returns `403` | `publish` | OIDC trusted publisher is not configured | Repair the npm trusted-publisher configuration |
| npm publish returns `409 Conflict` | `publish` | The version already exists | Confirm the idempotency check; otherwise select a new version |
| `Cannot find module @blackbelt-technology/...` | `electron` | Publish failed or dependency ordering changed | Restore `electron.needs: [resolve, publish]`; never bypass publish |
| Missing node-pty or other native prebuild triple | `electron` | Required platform artifact is absent | Repair the native dependency/prebuild set before release |
| DMG signing fails | `electron` | Apple certificate or signing secret is invalid | Renew the certificate or secret, then rerun the affected leg |
| Linux maker or Docker build fails | `electron` | Linux packaging or `Dockerfile.build` regressed | Reproduce with `packages/electron/scripts/docker-make.sh` |
| `builder-debug.yml` asset basename collision or release upload `404` | `github-release` | Several matrix legs produced the same debug filename | Preserve or expand the `Drop builder-debug logs (avoid asset basename collision)` step in `publish.yml` |
| `ci-checks :: Run pnpm test` (wall-clock or memory budget assertion, flake) | `ci-checks` | Unit test failed on the tagged commit | Read the latest `nightly-tests.yml` run and its `nightly-tests` issue; the rehearsal (`nightly.yml`) does NOT catch this class: it runs no unit suite |
| `ETARGET` / `E404` on publish or install right after publish | `publish`, `electron` | Registry propagation lag on the public registry | Re-run the failed job; the rehearsal does NOT catch it (loopback Verdaccio shows a version at once) |
| `EALLOWREMOTE` in "Set version from resolved tag" | `publish` | `publish.yml`'s own `npm version … --workspaces` under `npm@latest` refuses the `xlsx` remote tarball (fixed in 60a155465: `npm pkg set`) | Keep `npm pkg set`; the rehearsal does NOT catch a defect in `publish.yml`'s own step text, only its own copies of the commands (`nightly.yml` `verify-publish`) |
| `npm@latest` rejects `npm pkg set`, runtime-lock generation, or a per-package publish | `publish` | npm drift | `nightly.yml` `verify-publish` (ubuntu, `npm@latest`, loopback publish) fails first on `develop`; read its `nightly` issue |
| `tar` failure on Windows | `runtime-asset` | Windows runtime-asset packaging (GNU tar path) | Read the nightly `runtime-asset` win32-x64 leg: it rehearses this path |
| `EXDEV` in runtime-asset copy fallback | `runtime-asset` | Cross-device rename; fallback `scripts/build-runtime-asset.mjs:119-130` | NOT exercised by the rehearsal |
| Release notes are empty | `github-release` | The versioned changelog section is missing or malformed | Repair the changelog section created by `tag-and-push` |
| Release asset already exists | `github-release` | Tag/release state was reused | Inspect the existing release; do not overwrite blindly |

## After the release

`sync-release-version.yml` updates `site/src/data/latest-release.json`, then `deploy-site.yml` redeploys. If the site is not updated within about five minutes, inspect those two workflows in that order.

## Recovery

```bash
# Re-run only failed jobs and preserve successful jobs.
gh run rerun <run-id> --failed

# Cancel a stuck run.
gh run cancel <run-id>
```

### Finish a release by hand

Use when `github-release` failed after npm published (the Release is left a draft; `runtime-release-assert`, `site-redeploy` and `discord-announce` were skipped). Fix the cause first, then re-run the failed jobs if you can (`gh run rerun <run-id> --failed`). Only when a re-run cannot succeed:

```bash
R=BlackBeltTechnology/pi-agent-dashboard; TAG=vX.Y.Z
# 1. Attach the missing assets (from the run's artifacts) and publish the draft.
gh run download <run-id> -R $R -n <artifact> -D art
gh release upload $TAG -R $R art/<file> [...]
gh release edit $TAG -R $R --draft=false --latest
# 2. The runtime-release-assert job's check (prerelease true|false as resolved).
GH_TOKEN=$(gh auth token) node scripts/assert-runtime-release.mjs --version X.Y.Z --tag $TAG --prerelease false
# 3. Site: sync the latest-release data, then redeploy (both on develop, in this order;
#    wait for the first to finish before dispatching the second).
gh workflow run sync-release-version.yml -R $R --ref develop -f correlation=manual-$TAG
gh workflow run deploy-site.yml -R $R --ref develop
# 4. Discord: check the channel first (re-announcing is not deduplicated).
gh workflow run announce-release.yml -R $R --ref develop -f tag=$TAG
```

### Correct a release's update metadata

Use when a published Release carries a wrong `latest.yml` (Windows) — e.g. one arch's installer missing from `files[]` (v0.11.0, v0.12.0). electron-updater reads one `latest.yml` for every Windows arch and picks the `.exe` whose URL contains `process.arch`, else the first one, so the file must list every installer, x64 first.

```bash
R=BlackBeltTechnology/pi-agent-dashboard; TAG=vX.Y.Z
mkdir rollback rel
gh release download $TAG -R $R -p latest.yml -D rollback           # rollback copy, same asset name
gh release download $TAG -R $R -p 'PI-Dashboard-Setup-*.exe' -D rel
# Per-leg latest.yml from the Release run's artifacts (or rebuild each entry from rel/:
# size + `openssl dgst -sha512 -binary <f> | openssl base64 -A`).
gh run download <run-id> -R $R -n electron-win32-x64 -D x64
gh run download <run-id> -R $R -n electron-win32-arm64 -D arm64
python3 scripts/merge-latest-yml.py x64/nsis/latest.yml arm64/nsis/latest.yml   # merged into the x64 file
python3 scripts/merge-latest-yml.py --verify x64/nsis/latest.yml --version X.Y.Z rel
gh release upload $TAG -R $R x64/nsis/latest.yml --clobber
gh release download $TAG -R $R -p latest.yml -O /tmp/check.yml --clobber && cmp /tmp/check.yml x64/nsis/latest.yml
# Rollback: gh release upload $TAG -R $R rollback/latest.yml --clobber
```

`--clobber` deletes the old asset before uploading the new one: a client polling in that window gets a 404, logs an update error and retries on its next check. Upload the file under the name `latest.yml` (the asset is named after the file basename).

For a fully broken release, use the `release-revoke` skill. **Do not bypass the pipeline with a manual `npm publish`.** That loses OIDC trusted publishing, lockfile synchronization, changelog promotion, smoke gates, and Electron dependency ordering.

Current job details and invariants live in `.github/workflows/AGENTS.md` and `packages/shared/src/__tests__/publish-workflow-contract.test.ts`.
