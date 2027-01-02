# Release Process

How-to for cutting pi-agent-dashboard release.
Goal: **low-friction, human-curated release notes** — no generator
tooling; discipline during dev + curation pass at tag time.

## Overview

```mermaid
flowchart LR
    Dev["Development: PR appends bullets to [Unreleased]"] --> Cut["Cut release: Promote [Unreleased], bump + tag"] --> CI["CI publishes: npm + Electron, GitHub Release"]
```

Single source of truth: [`CHANGELOG.md`](../CHANGELOG.md). GitHub Release
body **extracted automatically** from matching section at tag time.

## Commit Conventions

[Conventional Commits](https://www.conventionalcommits.org/) prefixes,
enforced **by code review only** (no commit lint, no husky hooks).

| Prefix      | Meaning                                          |
|-------------|--------------------------------------------------|
| `feat:`     | User-visible new capability                      |
| `fix:`      | Bug fix                                          |
| `refactor:` | Internal restructure, no behaviour change        |
| `docs:`     | Docs-only changes                                |
| `test:`     | Test-only changes                                |
| `chore:`    | Dependency bumps, tooling, version bumps         |
| `ci:`       | CI / release workflow changes                    |

Optional scopes in parens encouraged (`feat(error-banner): …`).

## During Development

PR ships user-visible behaviour → **add bullet** under matching subsection
of `## [Unreleased]` in `CHANGELOG.md`:

```markdown
## [Unreleased]

### Added
- Drop-and-paste screenshots directly into the OpenSpec explore dialog.

### Changed

### Fixed
- Fork entryId timing: leaf registry now resolves the parent message correctly.
```

Bullets in **end-user language**, not commit-subject shorthand. Link to
relevant docs when helpful. Missing bullet does **not** block PR —
release author back-fills during curation.

## Dependency refresh

Security refresh of lockfile resolutions. Run from repo root.

### Refresh lockfile

```bash
pnpm update -r --no-save --lockfile-only
pnpm install
```

`--no-save` leaves every manifest untouched. Never bare `pnpm update -r`: rewrites workspace specifiers (`^0.12.1` → `workspace:^`, pi ranges → exact), breaks `scripts/verify-release-deps.mjs` and `scripts/verify-lockfile-versions.mjs`.
Full `pnpm install` after lockfile step clears stale nested orphans in hoisted layout. Check `pnpm exec openspec --version` after last install (checks workspace copy, not global one).

### Override rule

Advisory list comes from `pnpm audit --json` taken AFTER refresh — not from prior list.

- Critical/high transitive copy with fix inside parent range → one `pnpm-workspace.yaml` `overrides` entry.
- Selector bounded both sides inside one major: `"<pkg>@>=<major> <<fixed>"`.
- Comment names GHSA ids + removal condition (drop when lockfile regenerated without it resolves ≥ fixed).
- Fix needing a major bump → owner change, not an override.

### npm channel

npm ignores `pnpm-workspace.yaml` overrides. `runtime-lock.json` resolves at release against publish-time registry. After release: copy published `runtime-lock.json` to empty dir as `package-lock.json`, run `npm audit --package-lock-only` there. Own name → `ENOLOCK`.

### Playwright

Root `@playwright/test` pin + `playwright`/`playwright-core` overrides move together (coherence test: `packages/shared/src/__tests__/security-overrides-contract.test.ts`). Also bump docs-site pin and browser skill `npx playwright@<v>`. Re-audit `packages/browser-plugin/src/server/dedicated/dedicated-deny.ts` command inventory against new protocol.

### Triage

Commit `advisory-audit-snapshot.json` + `advisory-triage.md` in change dir. Check:

```bash
node scripts/check-advisory-triage.mjs --snapshot <dir>/advisory-audit-snapshot.json --triage <dir>/advisory-triage.md
```

## Cutting a Release

### 1. Curate `Unreleased`

- Review `git log <last-tag>..HEAD`; confirm every user-visible change has
  bullet under `## [Unreleased]`.
- Add anything contributors missed.
- Tighten wording. Reorder for impact.
- Pick next version per SemVer: feature additions → minor, bug fixes only
  → patch, breaking changes → major.

### 2. Promote `Unreleased` → versioned section

In `CHANGELOG.md`:

1. Rename `## [Unreleased]` → `## [<version>] - <YYYY-MM-DD>` (today, no
   leading `v`).
2. Insert fresh empty `## [Unreleased]` section **above** it:

   ```markdown
   ## [Unreleased]

   ### Added

   ### Changed

   ### Fixed

   ## [<version>] - <YYYY-MM-DD>
   ...
   ```

### 3. Bump workspace versions

```bash
npm version <version> --workspaces --include-workspace-root --no-git-tag-version
node scripts/sync-versions.js
```

First command updates `version` in `package.json` + every workspace under
`packages/*` in single edit. Second (`sync-versions.js`) rewrites every
inter-package dependency specifier (e.g.
`"@blackbelt-technology/pi-dashboard-shared": "^<old>"`) to bumped
version. Without it, published root declares `"pi-dashboard-server":
"^<old>"` while actual server tarball `^<new>` — inconsistent registry
metadata.

Verify: `git diff package.json packages/*/package.json` — expected:
lockstep `version` bumps + synchronised inter-package dep specifiers.

> Why separate script? npm CLI does not implement `workspace:` protocol
> (pnpm/yarn-only). Use plain semver ranges (`"^0.3.0"`) + sync at bump
> time. CI also runs `sync-versions.js` defensively in `publish.yml`
> after `npm version`, so forgotten local invocation does not corrupt
> release.

### 4. Commit

```bash
git add CHANGELOG.md package.json package-lock.json packages/*/package.json
git commit -m "chore(release): v<version>"
```

### Before step 5: read both nightlies

Tag gate does not prove the tag publishes. Check before tagging:
- `nightly-tests.yml` (03:00 UTC, issue label `nightly-tests`): unit suite that `pnpm test` runs in the tag gate, plus `budget` job green on `develop`.
- `nightly.yml` (04:13 UTC, issue label `nightly`): rehearsal of publish (`npm@latest` loopback publish), install smoke, Electron matrix, `runtime-asset` matrix green.
- The two can test different commits (design D1). Each report names its SHA (`<name> is red|green at <sha>.`). Compare SHAs, not times.
- Neither runs on the commit `tag-and-push` creates.
- Tag gate `pnpm test` does not collect the budget lane (`*.budget.test.*` needs `RUN_BUDGET_TESTS=1`). Release path never sets `RUN_BUDGET_TESTS` (pinned by release-gate clause 6, `packages/shared/src/__tests__/publish-workflow-contract.test.ts`). Wall-clock and memory assertions not yet in budget files still run in the tag gate.
- Fixed: GitHub retired the old darwin-arm64 runner label (job annotation: configuration `…-arm64-us-default` not supported). darwin-arm64 runner now `macos-latest` in `_electron-build.yml` and `_runtime-asset.yml`. See change: `rehearse-runtime-asset-matrix`.

Residual risk: what a green rehearsal does not prove (from `schedule-release-rehearsal` proposal.md). A green rehearsal does not prove the next tag will publish. These release failure classes stay uncovered:

| Failure class (seen in a real release) | Covered after this change? | Why not |
|---|---|---|
| `ci-checks :: Run pnpm test` (the most frequent measured failure: 4 attempts, mostly wall-clock and memory budget assertions) | Not by the rehearsal | `nightly.yml` runs no unit suite and no `pnpm run lint`; the tag gate still runs `pnpm test` (B3). What reduces this class is change `stabilize-blocking-test-lanes`: the budget files it creates are not collected by `pnpm test` and run in the `budget` job of `nightly-tests.yml`, and `nightly-tests.yml` runs the full suite on `develop` every night (issue label `nightly-tests`). Still open: budget assertions not yet moved into budget files (until `migrate-budget-assertions`), non-budget flakes, and the untested `tag-and-push` commit (next row). |
| Windows `runtime-asset` `tar` path | Yes | Nightly `runtime-asset` win32-x64 leg (`windows-latest`) runs `scripts/build-runtime-asset.mjs` GNU `tar` path (`:47-53`). See change: `rehearse-runtime-asset-matrix`. |
| `EXDEV` copy fallback (`scripts/build-runtime-asset.mjs:119-130`) | No | Not exercised. Spike never hit a cross-device rename. |
| Runtime-asset rehearsal gaps (design D2) | Partly | `pub/` tree differs on purpose (bumped versions, regenerated lock) and never feeds the asset build. Runtime lock resolves from Verdaccio URLs, not npmjs. Tree is `develop` `github.sha`, not a tag. Asset has no post-build minos check. No upload. |
| A defect in `publish.yml`'s own step text. Example: the v0.9.0 `EALLOWREMOTE` in "Set version from resolved tag", caused by `publish.yml`'s own `npm version` call under `npm@latest` | No | The rehearsal runs its own copies of the release commands (`nightly.yml` steps, `nightly-verdaccio-publish.mjs`), never `publish.yml`'s steps. `nightly.yml` never used `npm version`, so it would not have caught that failure. That instance was fixed in commit 60a155465 and is pinned by `publish-version-step-contract.test.ts`. |
| npm `E404` on publish, packages not resolving on the registry, `ETARGET` from propagation lag | No | Verdaccio makes a version visible at once. Public-registry visibility and lag cannot be reproduced on loopback. |
| OIDC token exchange, `--provenance`, `--access public`, `403`/`409` on publish, and any `npm@latest` behaviour that appears only on an authenticated upload to the real registry | No | Needs `id-token: write` and the real registry. The rehearsal must never hold either. `verify-publish` uploads to loopback with a fake token and `--no-provenance`. |
| An `npm@latest` refusal that `--allow-remote=all` suppresses | No | The rehearsal's workspace lock step and `generate-runtime-lock.mjs` pass that flag. |
| `assert-bundled-plugins-published.mjs` and the per-package `npm view` idempotency check of the release publish loop | No | The rehearsal publish script does not run them (`nightly-verdaccio-publish.mjs:211-233`). |
| `npm@latest` drift on macOS or Windows runners | No | Only `verify-publish` (ubuntu, the release `publish` job's runner) uses `npm@latest`. The Verdaccio publishes inside the `electron` legs use the runner's npm; the release `electron` job does not publish. |
| `tag-and-push` (commit, tag, push) | No | Forbidden by the safety contract (`nightly-workflow-contract.test.ts:71-89`). |
| `github-release` (notes extraction, `latest-mac.yml` merge, asset upload) | No | Creating a release is forbidden. |
| `runtime-release-assert`, `site-redeploy`, `discord-announce` | No | They act on a published release. |
| Deterministic test failure on the tagged commit | No | `tag-and-push` creates a new commit that was never tested (`publish.yml:224-227`). `nightly-tests.yml` tests `develop` HEAD as of its 03:00 UTC run and the rehearsal builds `develop` HEAD as of its 04:13 UTC run, which can be a different commit (design D1); neither runs on that commit. |
| macOS signing and notarisation (once `macos-notarization` lands) | No | `nightly.yml` passes no signing secrets to `_electron-build.yml` (`nightly.yml:178-192`), so the macOS legs take the unsigned path. |
| Release-only jobs proposed by active changes (`server-launch-smoke`, `mobile-android`, Authenticode signing) | No | Non-goal here. See Impact. |

Newly covered:
- A new `npm@latest` that breaks `npm pkg set`, runtime-lock generation and lint, or per-package publishing (`verify-publish` under `npm@latest`, to loopback). This is preventive: no measured release failure is known that it would have caught.
- The install-smoke legs (`smoke` job).
- The macOS Intel launch smoke and runtime-lock generation for a first-party package that is missing from the publish set. Both already exist in the `electron` legs (`nightly-verdaccio-publish.mjs:229`). They only start running nightly because the cron is enabled.
- `runtime-asset` matrix (darwin-arm64 `macos-latest`, darwin-x64 `macos-15-intel`, linux-x64 `ubuntu-latest`, linux-arm64 `ubuntu-24.04-arm`, win32-x64 `windows-latest`), incl. Windows `tar` path. Lives once in `_runtime-asset.yml` (`on: workflow_call`, inputs `ref`, `version`, `registry_url`). `publish.yml` job `runtime-asset` calls it in release mode (empty `registry_url`): `pnpm install --frozen-lockfile --ignore-scripts`, `node --import tsx scripts/build-runtime-asset.mjs`, upload `electron-runtime-<platform>-<arch>`. `nightly.yml` job `runtime-asset` calls it in rehearsal mode (`ref: github.sha`, `registry_url: http://localhost:4873`): needs `resolve` only (not `verify-publish`), in `report.needs`. Publishes nightly version to loopback Verdaccio from second checkout `pub/` (own pnpm store `$RUNNER_TEMP/pnpm-store-pub`), then runs same install+build in pristine root against loopback. No upload. No dependency cache. `MACOSX_DEPLOYMENT_TARGET=13.0` exported on asset build. See change: `rehearse-runtime-asset-matrix`.

### 5. Tag and push

```bash
git tag v<version>
git push origin develop
git push origin v<version>
```

Tag push triggers `.github/workflows/publish.yml`.

## What CI Does

On `v*` tag push, `publish.yml`:

1. **`publish` job** — publishes **five npm packages** in one invocation
   of `npm publish --workspaces --include-workspace-root --provenance
   --access public`:
   - `@blackbelt-technology/pi-agent-dashboard` (root metapackage)
   - `@blackbelt-technology/pi-dashboard-shared`
   - `@blackbelt-technology/pi-dashboard-extension`
   - `@blackbelt-technology/pi-dashboard-server`
   - `@blackbelt-technology/pi-dashboard-web`

   Job runs `node scripts/sync-versions.js` between `npm version` +
   `npm run build` so inter-package dep specifiers match bumped version
   even if release author forgot local invocation.

   `packages/electron` marked `"private": true`, auto-skipped by
   `npm publish --workspaces`; ships as native installers via Electron
   job.

2. **`electron` job (matrix)** — builds DMG + update ZIP (macOS arm64 + x64),
   DEB + AppImage (Linux x64 + arm64), NSIS `Setup.exe` + ZIP (Windows x64 + arm64).
   Darwin leg (`_electron-build.yml`): runs `electron-builder --mac
   --prepackaged <.app>` with no CLI target (`mac.target: [dmg, zip]` in
   `packages/electron/electron-builder.yml`). CLI target (e.g. a bare `dmg`
   arg after `--mac`) overrides config, drops ZIP. Emits `PI-Dashboard-<v>-<arch>.dmg`,
   `.zip`, `.zip.blockmap`, `latest-mac.yml`. Then step "Verify the macOS
   update ZIP round-trips the .app": `scripts/zip-roundtrip-check.sh
   <src.app> <zip>` → `ditto -x -k` into `$RUNNER_TEMP` (never `out/`);
   manifest diff (path·mode·sha256; symlinks readlink); `codesign-strict-check.sh`
   on extracted .app; `codesign --verify --deep --strict` exit-status parity.
   Per-user NSIS artifact `PI-Dashboard-Setup-<version>-<arch>.exe`; portable
   `.exe` dropped; `.zip` unchanged. appId `hu.blackbelt.pi-dashboard`
   immutable after first NSIS release — changing it strands installed users
   on the old Add/Remove Programs entry.
3. **`github-release` job** —
   - Extracts `## [<version>]` section from `CHANGELOG.md` →
     `release-notes.md`.
   - Extraction fails / returns empty → writes one-line fallback body
     pointing at `CHANGELOG.md`, logs warning.
   - Calls `softprops/action-gh-release@v2` with
     `body_path: release-notes.md`, `draft: true`, all Electron artifacts
     attached.
   - Update metadata, before upload (softprops dedups assets by basename):
     - `Install pyyaml for the update-metadata merges` — one install, guarded
       on any `latest-mac.yml` / `latest.yml` under `electron-*`.
     - `Merge macOS update metadata` — `scripts/merge-latest-yml.py` → one
       `latest-mac.yml` (arm64 + x64). Input: `find electron-darwin-* -name
       latest-mac.yml | LC_ALL=C sort` → arm64 leg first → deterministic
       bytes. Root `path`/`sha512` = arm64 leg `files[0]`.
     - `Merge Windows update metadata (x64 + arm64 → one latest.yml)` — x64
       first, duplicate `latest.yml` deleted.
     - `Verify Windows update metadata against the installers` — `merge-latest-yml.py --verify <latest.yml> --version "$RELEASE_VERSION" <electron-win32-* dirs>`.
       Exit 1, one `::error::` per problem → job red → no Release uploaded.
       Checks: `files[]` `.exe` set == `PI-Dashboard-Setup-*.exe` on disk;
       size + base64 sha512 match; root `version` == release; x64 first;
       root `path`/`sha512` == `files[0]`.
     - `Verify merged macOS update metadata` — `merge-latest-yml.py --verify
       <latest-mac.yml> --version "$RELEASE_VERSION" --platform mac
       <electron-darwin-* dirs>`. Runs after Windows verify, before upload.
       Exit 1 → no Release created. Checks: every `.dmg`/`.zip` in `files[]`
       with matching sha512 + size; no extra entries; exactly one `.zip` per
       arch with a `.dmg`; root `version` + every filename version token =
       release; root `path`/`sha512` == `files[0]`; `minimumSystemVersion`
       present. `.blockmap` ignored.
     - `Assert update metadata present for each installer` also fails when an
       `electron-darwin-*` dir has `.dmg` but no `.zip` (dmg ⇒ zip).
   - Why Windows merge: both Windows legs emit `latest.yml`. v0.11.0 shipped
     arm64-only `files[]` (x64 clients offered arm64 installer). v0.12.0
     `github-release` 404'd on asset update. electron-updater reads one
     `latest.yml` for all Windows arches.
   - Why macOS ZIP: electron-updater 6.8.9 `MacUpdater` installs ZIP only
     (`findFile(files, "zip", ["pkg","dmg"])`, else
     `ERR_UPDATER_ZIP_FILE_NOT_FOUND`). v0.7.0 → v0.12.x shipped DMG-only
     `latest-mac.yml` → Macs saw updates, never installed. ZIP per arch
     routed by `arm64` token in URL (`filterFilesForArch`).
   - Asset size: ~+580 MB per release (two ZIPs ≈ DMG size each + blockmaps).
   - ZIP install needs Developer-ID signing (`macos-notarization`).
     Ad-hoc builds (`codesign -dv` → `Signature=adhoc`) cannot auto-update;
     one-time reinstall from DMG.
   - Verify red after npm publish → npm already live, no public Release.
     Recover: [release-pipeline runbook](../.pi/skills/ci-troubleshoot/references/release-pipeline.md)
     → "Finish a release by hand" / "Correct a release's update metadata".
4. **`discord-announce` job** — posts release notes to community Discord.
   `needs: [resolve, github-release]`; runs alongside `site-redeploy`.
   Fires only when `github-release` succeeded AND `is_prerelease != 'true'`
   — prereleases stay quiet. `continue-on-error: true` — webhook failure
   never reds release. Reads repo secret `DISCORD_RELEASE_WEBHOOK` via env
   `DISCORD_WEBHOOK_URL`; secret unset → step logs skip, exits 0.
   Sparse `actions/checkout@v4` of `scripts/discord-release-announce.mjs`.
   `gh release view "$TAG" --json name,url,body > release.json`, then
   `node scripts/discord-release-announce.mjs release.json "$TAG"`.
   Script posts FULL body, no truncation. Splits on line boundaries into
   ≤ 4000-char embeds, one embed per message, sequential (`?wait=true`).
   Titles `Released <name>`; continuations `Released <name> (i/N)`. Title
   ≤ 256 chars (name shortened with `…`). Empty body → `_No release notes._`.
   Every message `allowed_mentions: { parse: [] }` blocks @everyone / role /
   user pings. HTTP 429 → waits `retry_after`, max 5 retries per message;
   `retry_after` > 60 s aborts. Other failure → exits non-zero with Discord
   status + body, never webhook URL.

Release lands as **draft** — nothing published until *Publish* clicked on
GitHub Releases page.

## Manual Fallback

Auto-extracted body rendered incorrectly (missing section, wrong version,
truncated bullets) → fix before publishing:

1. Open draft release on GitHub.
2. Replace body with correct content from `CHANGELOG.md`.
3. Click *Publish release*.

Worst case (no release at all, wrong artifacts) → delete tag, fix, re-push:

```bash
git push --delete origin v<version>
git tag --delete v<version>
# fix the issue, bump if needed
git tag v<version>
git push origin v<version>
```

## After Publishing

- Discord announce fires from `discord-announce` job — see
  [Discord Announcement](#discord-announcement).
- X / other channels still manual.
- Monitor GitHub Issues for install/upgrade regressions.
- Leave `## [Unreleased]` empty-but-present so next contributor has
  obvious target.

## Discord Announcement

Automatic. `discord-announce` job in `publish.yml` posts release notes to
community Discord `#releases` (announcement channel) after `github-release`
succeeds. Posts full release body via `scripts/discord-release-announce.mjs`
(split into ≤ 4000-char embeds; v0.10.0 ≈ 37k chars → ~10 messages). Best-effort — see
[What CI Does](#what-ci-does) job 4.

One-time setup:

1. Discord channel → Edit Channel → Integrations → Webhooks → New Webhook.
2. Copy webhook URL.
3. `gh secret set DISCORD_RELEASE_WEBHOOK` (repo secret).

Partial failure: may leave only first messages posted. Recovery: delete
partial messages in `#releases`, then GitHub Actions → release run →
"Re-run failed jobs" on `discord-announce`.

Rollback: delete `DISCORD_RELEASE_WEBHOOK` secret (job skips, exits 0) or
delete `discord-announce` job.

Community invite: <https://discord.gg/DrNebZ3pF5>.

### Manual re-announce

`.github/workflows/announce-release.yml` — `workflow_dispatch` only, required
input `tag` (e.g. `v0.12.0`). Use when release finished outside `publish.yml`
and `discord-announce` never ran.

```bash
gh workflow run announce-release.yml --ref develop -f tag=v0.12.0
```

Or Actions tab → *Announce release* → *Run workflow*.

Runs `node scripts/announce-release.mjs`:

- Validates tag format first (`vMAJOR.MINOR.PATCH[-pre]`).
- Refuses missing / draft release ("not found or still a draft").
- Refuses prerelease.
- `DISCORD_RELEASE_WEBHOOK` unset → logs skip, run green.
- Else posts via `scripts/discord-release-announce.mjs` (same format,
  `allowed_mentions: {parse: []}`).
- Not best-effort: Discord failure → red run.
- Not deduplicated. Check `#releases` before re-running.
- Token `contents: read`.

## macOS code signing & notarisation

Signing runs in `electron-forge package` (`packages/electron/forge.config.ts`).

- `osxSign` (`hardenedRuntime`, `packages/electron/entitlements.plist`) gated on env `APPLE_IDENTITY`.
- `osxNotarize` added only when notary creds present.
- electron-builder does NOT re-sign (`CSC_IDENTITY_AUTO_DISCOVERY=false`).

Notary creds (pick one):

- App Store Connect API key (preferred): `APPLE_API_KEY_P8` → written to file, path exported as `APPLE_API_KEY`; plus `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`.
- Apple ID: `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` (→ `APPLE_ID_PASSWORD`), `APPLE_TEAM_ID`.
- API key requires Account Holder to enable App Store Connect API access. Admin cannot.

GitHub secrets (all optional on `_electron-build.yml`):

- `CSC_LINK` — base64 `.p12`.
- `CSC_KEY_PASSWORD`.
- `APPLE_IDENTITY` — cert CN `Developer ID Application: … (TEAMID)`.
- Notary creds above.

CI flow (`_electron-build.yml`):

1. Step "Import macOS signing certificate": temp keychain in `$RUNNER_TEMP`. Skips without `CSC_LINK`.
2. Make step: `forge package` → electron-builder DMG + ZIP.
3. DMG: `codesign` → `notarytool submit --wait` → `stapler staple` → `stapler validate`.
4. Verify: `codesign --verify --deep --strict` + `spctl -a -t exec` must print `Notarized Developer ID`.

Stapling rewrites DMG after `latest-mac.yml` hashed it. MacUpdater applies ZIP, so update path unaffected.

`publish.yml`:

- electron job `secrets: inherit`.
- `resolve` step "Check macOS signing secrets": stable tag + missing secret → error before npm publish.
- prerelease + missing `CSC_LINK`/`CSC_KEY_PASSWORD`/`APPLE_IDENTITY` → `::warning::`, unsigned build (`_electron-build.yml` drops `APPLE_IDENTITY` when no signing keychain).
- prerelease + signing secrets present, notary creds incomplete → `::warning::`, signed but NOT notarised build (Forge `osxSign` runs, `osxNotarize` + DMG notarise skipped).

Local identity: Team ID `J48AK8FRS9`. Cert valid 2026-12-11 → 2028-01-10 (renew before expiry). Issued by Account Holder. Files live in `~/Documents/Config/BlackBelt/apple-signing` (private, never commit).

Failure modes:

- App-specific password rotated or 2FA expired → notary auth fails. Regenerate secret.
- notarytool rate limit / Apple queue delay → retry job.
- Cert expiry → sign fails. Renew, re-export `.p12`, update `CSC_LINK` + `CSC_KEY_PASSWORD`.
- Missing secret on stable tag → publish blocked by guard.

Rollback:

- Revert signing commit, or unset `APPLE_IDENTITY` secret → unsigned build.
- Unsigned build allowed on prerelease only. Stable tags fail guard until guard removed.
- Unsigned build cannot apply auto-update (Squirrel.Mac/MacUpdater requires signed + notarised app).

## Windows code signing (SignPath)

Provider: SignPath Foundation. Publisher shown by Windows: `SignPath Foundation`.

Status today: production certificate NOT issued yet. `WINDOWS_SIGNING_POLICY` unset. Stable releases still ship unsigned.

Scope:

- Signs `pi-dashboard.exe` (inside ZIP) + NSIS `Setup.exe` on both Windows legs, x64 and arm64.
- Two signing stages per leg: app exe first (stage 1, config `windows-app`), then installer (stage 2, config `windows-installer`).
- 4 manual approvals per signed stable release (2 stages × 2 architectures).
- Nightly and prerelease builds NEVER signed (`nightly.yml` passes `""`, `publish.yml` prerelease passes `""`).

Enable (stable releases only):

- Repo variable `WINDOWS_SIGNING_POLICY=release-signing`.
- Repo secret `SIGNPATH_API_TOKEN` — token of SignPath user `CI builds`. Never an admin user's token.
- `publish.yml` `resolve` step "Check Windows signing configuration": fails before npm publish when policy set without token, or policy value is not `release-signing`.
- SignPath GitHub App (https://github.com/apps/signpath) installed on org BlackBeltTechnology, repo access `pi-agent-dashboard` only, not suspended. Connector fetches artifact + origin through it.

Approval flow:

1. SignPath step in `_electron-build.yml` submits each artifact (`signing-input-win32-<arch>-{app,installer}`).
2. Step waits for manual approval in SignPath. Approval URL in job log of the SignPath step.
3. Each stage waits max 9000 s. Timeout or denial → leg fails.
4. npm already published when Electron legs run. Failure delays GitHub Release, not npm.
5. Re-run failed legs. Each re-run starts new signing requests (new approvals).

After signing:

- Stage 1 replaces app exe before ZIP + NSIS pack, so both contain signed file.
- Stage 2 replaces installer, then `packages/electron/scripts/rebuild-blockmap.mjs` rebuilds `.blockmap`, `scripts/merge-latest-yml.py --refresh` updates `latest.yml` hashes.
- `packages/electron/scripts/verify-windows-signatures.ps1` checks app exe, installer, and exe inside ZIP.
- `release-signing`: status `Valid`, signer `SignPath Foundation`, timestamp present.
- `test-signing`: signer is test certificate, status not `NotSigned`/`HashMismatch`.
- PE metadata: both signed files carry product name `PI Dashboard` and matching `ProductVersion`.

SignPath configs `windows-app` and `windows-installer` mirrored in `.signpath/*.xml`. Change both SignPath and repo copies.

Rehearsal (no tag, no release):

- Dispatch `ci-electron.yml` with `windows_signing=test-signing`.
- Runs job `build-signed` (uncached, `win32` only, receives `SIGNPATH_API_TOKEN`).
- Self-signed cert. Status never `Valid`. Expected, passes verify.

Failure modes:

- Missing `SIGNPATH_API_TOKEN` with policy set → `resolve` guard fails before npm publish.
- App missing or suspended → SignPath step fails with `400 ... Failed to retrieve GitHub App token`. Install or unsuspend (org Settings → GitHub Apps → SignPath → Configure), re-run failed legs.
- Approval timeout (9000 s) or denial → leg fails, no GitHub Release. Re-run legs.
- Verify script mismatch (wrong signer, no timestamp, bad status) → leg fails.
- SignPath outage → clear `WINDOWS_SIGNING_POLICY`, ship unsigned.
- Leaked `SIGNPATH_API_TOKEN` → can only submit requests; `release-signing` also needs verified repo build + manual approval.

Rollback:

- Clear repo variable `WINDOWS_SIGNING_POLICY` → builds unsigned again. No code revert.

## Rollback: bad auto-update release

Production tags `vX.Y.Z` publish immediately, not draft.
Production releases ship `latest.yml`, `latest-mac.yml`, `latest-linux.yml`.
macOS release assets: `.dmg` (manual install) + `.zip` + `.zip.blockmap` (auto-update).
Bad macOS ZIP → same supersede path below; `latest-mac.yml` must list both arch ZIPs.
electron-updater clients resolve `/releases/latest`.

Stop NEW clients updating to bad release: flip release back to draft.

```bash
gh release edit v<version> --draft
```

Draft release excluded from `/releases/latest`.
electron-updater stops resolving it.
Unpublish via GitHub UI works too.

Flip to draft does NOT recall update already downloaded or applied.
Draft only prevents further clients resolving release.

Supersede bad release clients already pulled: cut higher production tag `vX.Y.Z+1`.
Clients update forward.
Deletion alone does not roll clients back.

Bad `latest*.yml` shipped (wrong sha512, missing file): re-cut corrected metadata under higher tag.
Do not hand-edit release assets.
sha512 in `latest*.yml` must match uploaded binary.

Full revoke (delete release + tag + npm deprecate): use `release-revoke` skill.
