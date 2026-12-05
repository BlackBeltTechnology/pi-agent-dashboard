# Design: release-pipeline-followups-0-12

## Context

- `publish.yml` job order: `publish` (npm) `needs` `tag-and-push`; `electron` `needs: [resolve, publish]`; `github-release` `needs: [resolve, publish, electron, runtime-asset]` (`.github/workflows/publish.yml:244`, `:571`, `:627`). `github-release` downloads every `electron-*` artifact and uploads `electron-*/**/*` in one `softprops/action-gh-release@v2` call (`:767`). softprops keys assets by basename. Two existing steps defuse basename clashes: `builder-debug.yml` is deleted (`:683`), and the two `latest-mac.yml` legs are merged by `scripts/merge-latest-mac.py` (`:699`), with `pip install pyyaml` only when 2+ mac files exist. Nothing handles the two Windows `latest.yml` legs.
- softprops creates the release as a draft, uploads, then publishes. A failed upload leaves a draft, so `runtime-release-assert`, `site-redeploy` and `discord-announce` (all `needs: github-release`, `if: result == 'success'`) are skipped.
- `scripts/merge-latest-mac.py:28-67`: dedupes `files[]` by URL in argv/glob order, mirrors `files[0]` into the legacy root `path`/`sha512`, and requires every leg to agree on `minimumSystemVersion`. Its test `scripts/__tests__/merge-latest-mac.test.mjs:24-35` spawns `python3` and requires pyyaml under CI.
- electron-updater 6.8.9, `node_modules/electron-updater/out`:
  - `providers/Provider.js:30-39` `getChannelFilePrefix()`: `-linux[-arch]` on Linux, `-mac` on darwin, `""` elsewhere. Windows uses a single `latest.yml` for every arch.
  - `providers/Provider.js:74-90` `findFile(files, "exe")` (called by `NsisUpdater.js:33`): keeps the `.exe` entries, returns the first whose URL contains `process.arch`, else the first `.exe`.
  - Installer names are `PI-Dashboard-Setup-<v>-x64.exe` and `-arm64.exe` (`packages/electron/electron-builder-nsis.json:29`); `"arm64"` does not contain `"x64"`.
- `discord-announce` (`publish.yml`, end of file) posts with `scripts/discord-release-announce.mjs release.json <tag>` after `gh release view <tag> --json name,url,body`; the script enforces chunking and `allowed_mentions: {parse: []}`.
- `release-cut` (`.pi/skills/release-cut/SKILL.md:30-35`) expects to run on `develop` and asks before continuing elsewhere; its recovery loop fixes on `develop` and force-moves the tag. `publish.yml` `resolve` (`:39-95`) only computes version/tag/prerelease; nothing checks that the tag is reachable from `develop`. `tag-and-push` refuses a CHANGELOG that already has a `## [<version>]` section.
- The repository's default branch is `develop`, so a `workflow_dispatch` workflow is dispatchable once merged there.

## Goals / Non-Goals

**Goals:**
- One `latest.yml` per release that serves x64 and arm64 Windows clients their own installer, produced by CI with no hand work, and verified before the GitHub Release goes public.
- A way to announce a release that was finished outside `publish.yml`.
- Ship the socket-unbind fix to npm in 0.12.1 without shipping #1253.

**Non-Goals:**
- Changing electron-updater, the NSIS build, or installer names.
- Moving the metadata check before npm publish: `latest.yml` exists only after the Electron builds, which run after `publish`.
- Re-running `publish.yml` jobs from the outside (a reusable "post-release" workflow). Site redeploy is already two dispatchable workflows; the runbook covers it.
- A programmatic migration for Windows-on-ARM clients now on the x64 build (see Risks).
- Fixing the macOS-Intel launch-smoke stall or v0.11.0's metadata.
- macOS in-app updates: electron-updater's `MacUpdater` needs a `.zip` entry (`node_modules/electron-updater/out/MacUpdater.js:80-83`, `findFile(files, "zip", ["pkg", "dmg"])`), but releases ship DMG-only `latest-mac.yml`. Found during this review; a separate change.

## Decisions

### D1. One platform-aware merge script with a verify mode

`scripts/merge-latest-mac.py` becomes `scripts/merge-latest-yml.py`:

- `merge-latest-yml.py <file> [<file> …]`: the current merge, plus D2's Windows order. Merged into the FIRST path given, the others deleted (unchanged contract). The `minimumSystemVersion` agreement check stays and applies whenever a leg carries the key (only macOS legs do). Messages name the basename they were given.
- `merge-latest-yml.py --verify <latest.yml> --version <v> <installer-dir> [<installer-dir> …]`: fails (exit 1, one `::error::` per problem) unless:
  - the `.exe` URLs in `files[]` equal the set of `PI-Dashboard-Setup-*.exe` basenames found under all given dirs;
  - each entry's `size` equals the file size and its `sha512` equals the base64 SHA-512 of that file;
  - root `version` equals `<v>`;
  - `files[]` is in D2 order and the root `path`/`sha512` equal `files[0]`'s `url`/`sha512`.
  With no `.exe` under the dirs it logs and exits 0; installers without the `latest.yml` file fail.

Python, not Node: `github-release` installs no npm dependencies, pyyaml is the parser the merge already uses, and the existing test harness already requires pyyaml under CI.

Alternative considered: a sibling `merge-latest-win.py`. Rejected: two copies of the same dedupe/legacy-field logic drift.

### D2. Deterministic Windows order: x64 first

Only `.exe` entries are reordered. When the merged `files[]` holds `.exe` entries, they are stably sorted by arch rank parsed from the URL: `x64` → 0, `arm64` → 1, anything else → 2. The root keys (`version`, `releaseDate`, `path`, `sha512`) are then seeded from the leg whose file ranks first, so the merged Windows file is the same whatever order the glob yields. Non-`.exe` entries (macOS DMGs) keep today's argv order and root seeding, so `latest-mac.yml` output is byte-for-byte what it is today (the existing macOS test case "mirrors path/sha512 from the first file" stays valid).

Why x64 first: `findFile` falls back to the first `.exe` when no URL contains `process.arch`. The only realistic fallback client is Windows on ARM running an x64 build of the app (its `process.arch` is `x64`, which matches anyway) or a future arch; x64 runs on both shipped architectures. There is no ia32 build, so a 32-bit client can run neither installer whatever the order. Today the Windows merge does not exist. The macOS merge's determinism (electron-build-pipeline "macOS build emits unified latest-mac.yml": byte-identical regardless of build order) comes from the sorted glob in the workflow, which this change leaves as is.

### D3. Workflow wiring

In `github-release`, after "Drop builder-debug logs":

```mermaid
flowchart LR
  A[download electron-* artifacts] --> B[drop builder-debug.yml]
  B --> P[pip install pyyaml]
  P --> C[merge latest-mac.yml legs]
  P --> D[merge latest.yml legs in electron-win32-*]
  C --> E[assert macOS update gate]
  D --> F[verify Windows latest.yml]
  E --> G[assert metadata per installer]
  F --> G
  G --> H[softprops upload + publish]
```

- `pip install --quiet pyyaml` moves into one step before both merges, run when any `latest-mac.yml` or `latest.yml` exists under `electron-*` (every real release). The macOS step drops its own install.
- Windows merge (verbatim intent, `shell: bash`, `set -euo pipefail`):
  ```bash
  mapfile -t WIN_YML < <(find electron-win32-* -name latest.yml 2>/dev/null | sort || true)
  if [ "${#WIN_YML[@]}" -ge 2 ]; then python3 scripts/merge-latest-yml.py "${WIN_YML[@]}"; else echo "${#WIN_YML[@]} latest.yml found — no merge needed"; fi
  ```
  The `find` runs inside a process substitution, whose exit status `mapfile` does not propagate, so a no-match glob cannot kill the step; the `|| true` is kept only for symmetry with the macOS step.
- Windows verify, next step:
  ```bash
  mapfile -t WIN_YML < <(find electron-win32-* -name latest.yml 2>/dev/null | sort || true)
  mapfile -t WIN_DIRS < <(find . -maxdepth 1 -type d -name 'electron-win32-*' | sort)
  [ "${#WIN_DIRS[@]}" -eq 0 ] && { echo "no Windows artifacts — nothing to verify"; exit 0; }
  python3 scripts/merge-latest-yml.py --verify "${WIN_YML[0]:-electron-win32-missing/latest.yml}" --version "$RELEASE_VERSION" "${WIN_DIRS[@]}"
  ```
  After the merge exactly one `latest.yml` remains, so `WIN_YML[0]` is the merged file whichever leg it lives in. `RELEASE_VERSION` comes from `needs.resolve.outputs.version` through `env`.
- These steps run on `ubuntu-latest`, so the no-bash-on-Windows rule does not apply to them. The existing "Assert update metadata present for each installer" step stays.

### D4. `announce-release.yml`

- Trigger: `workflow_dispatch` only, input `tag` (string, required). No `release:` trigger (releases created with `GITHUB_TOKEN` cannot start runs, see `site-redeploy`).
- One job, `ubuntu-latest`, `permissions: contents: read`, `timeout-minutes: 5`, no cache, sparse checkout of `scripts/announce-release.mjs` and `scripts/discord-release-announce.mjs` only.
- The step is one line, `node scripts/announce-release.mjs`, with `TAG`, `GH_TOKEN` and `DISCORD_WEBHOOK_URL` in `env`. The logic lives in the script so it is testable with a stub `gh` on `PATH` and a local HTTP stub as the webhook (precedent: `scripts/site-drift-decision.mjs` + `scripts/__tests__/site-drift-decision.test.mjs`).
- Order of checks in the script, each failing red before anything later runs:
  1. `TAG` (from `env: TAG: ${{ inputs.tag }}`; no `${{ inputs.* }}`, `${{ github.event.inputs.* }}` or `${{ secrets.* }}` inside any `run:`) must match `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`.
  2. `gh release view "$TAG" --json name,url,body,isDraft,isPrerelease` must succeed. A draft is not visible to a `contents: read` token, so "not found" is reported as "release not found or still a draft".
  3. `isDraft` or `isPrerelease` true → refuse with the reason.
  4. Webhook secret unset → log the skip and exit 0 (only after the release checks, so a bad tag never passes silently).
- The webhook reaches the script only as `env: DISCORD_WEBHOOK_URL`; it is never echoed and never placed on a command line.
- Not `continue-on-error`: the operator dispatching it wants a red run when Discord rejects the post. The in-pipeline `discord-announce` stays best-effort.
- `scripts/discord-release-announce.mjs` is reused unchanged (the new script writes the `gh release view` JSON to a temp file and runs it with that file and the tag), so chunking, titles, 429 handling and `allowed_mentions` stay identical.
- Re-announcing a tag twice is not prevented; the runbook says to check the channel first.
- Security-hardening outcome (task 4.10), no open findings:
  - Input: `TAG` reaches the job only as `env`; the script checks the anchored regex before any `gh` call and passes it as one argv element (`spawnSync`, no shell), so `;id`, spaces and newlines are rejected (E7) and cannot inject.
  - Secret: `DISCORD_WEBHOOK_URL` is read from `env` only, never logged and never on argv; the `gh` child gets it blanked; `discord-release-announce.mjs` redacts the URL and its last two path segments from Discord error bodies and replaces network errors (which can embed the URL) with a fixed message (X16).
  - Token scope: top-level and job `permissions: contents: read`; `GH_TOKEN` only reads the release; checkout is sparse (two scripts) with `persist-credentials: false`, so no token is left in `.git/config`.
  - Output: release text cannot ping anyone (`allowed_mentions: {parse: []}`, X15); refusal messages carry only the validated tag and `gh`'s stderr.
  - Trigger: `workflow_dispatch` needs repo write access; no `release:`/`pull_request_target` trigger, so no untrusted actor can start it.

Alternative considered: a `workflow_dispatch` path inside `publish.yml`. Rejected: `publish.yml` dispatch already means "cut a release" (`tag-and-push`); a second mode widens the blast radius of a mis-dispatch.

### D5. Correcting v0.12.0 first

An operator step, run before any code of this change lands: download `latest.yml` from the `electron-win32-x64` and `electron-win32-arm64` artifacts of run 47328843408 (both artifacts are listed on that run). Merge them with the existing `scripts/merge-latest-mac.py`, passing the x64 file first (its order and root seeding follow argv). Check the result against the D1 verify rules by hand: download both `.exe` assets from the release (GitHub exposes only `size` and a sha256 digest, so sha512 must be computed: `openssl dgst -sha512 -binary <f> | openssl base64 -A`). Keep the current asset as the rollback copy in its own directory, still named `latest.yml` (`gh release upload` names the asset after the file basename), then `gh release upload v0.12.0 latest.yml --clobber`. Rollback = `gh release upload v0.12.0 rollback/latest.yml --clobber`. `--clobber` deletes the old asset before uploading the new one, so a client polling in that window gets a 404, logs an update error and retries on its next check. Afterwards the release again holds both installers plus matching metadata, which is what `electron-build-pipeline` "Update-metadata uploaded with installers in the same release" requires of a release. The ci-cd clause "no second-stage workflow run SHALL edit the release" binds workflows; this is a recorded manual correction.

### D6. 0.12.1 on a patch branch

- `release/v0.12.1` is cut from `release/v0.12.0` (`a97b44aeb`), which already holds the socket-unbind and Windows bash-gate fixes. This change's commits land on `develop` first and are cherry-picked.
- CHANGELOG: on the branch, the 0.12.1 bullets go under `## [Unreleased]` (Fixed: gateway socket unbind never deletes a replacement socket; Windows auto-update serves each arch its own installer). `release-cut`'s promote step turns `[Unreleased]` into `[0.12.1]`; it then tags and pushes by hand, so `publish.yml` runs from the tag push and `tag-and-push` is skipped.
- `release-cut` is followed with these branch adaptations (its text assumes `develop`):
  - pre-flight "On the release branch": confirm `release/v0.12.1` explicitly;
  - the pre-tag smoke dispatch uses `--ref release/v0.12.1`, and the "nightly on develop is green" check is skipped (develop contains #1253, so it says nothing about this tree);
  - the push step pushes `release/v0.12.1` and the tag, never `develop`;
  - the recovery loop's "fix on develop → force-move the tag" becomes "fix on `release/v0.12.1` (and cherry-pick to `develop`) → force-move the tag within the branch". The tag never points at a commit containing `6462d6a67` (#1253).
- Code commits of this change are kept separate from `openspec/` commits so only code is cherry-picked. Conflicts in `AGENTS.md` rows (the branch's rows predate #1253) are resolved by keeping the branch's rows plus the new ones.
- After the release, the branch is merged back into `develop` by convention, so `develop` history contains the tag and the CHANGELOG section. Nothing enforces this; the task verifies it.

## Risks / Trade-offs

- [Windows-on-ARM clients that auto-updated to v0.12.0 before D5 run the x64 build and keep getting x64 (`process.arch` is `x64`)] → functional under emulation; recovery is one manual install of `PI-Dashboard-Setup-<v>-arm64.exe`, noted in the 0.12.1 CHANGELOG. D5 goes first to keep this group small. Accepted trade-off.
- [x64 Windows clients offered v0.11.0 got the arm64 installer, which does not extract on x64 (`.github/workflows/_electron-build.yml:1012`)] → they stayed on their earlier build, or in the worst case need a manual reinstall; they are offered the corrected latest release on the next check. Not verifiable from CI.
- [Replacing an asset on a published release while clients poll] → `--clobber` is delete-then-upload, so there is a short 404 window; clients log an update error and retry on the next check. electron-updater verifies the sha512 of the installer it downloads, so a stale read cannot install the wrong file.
- [Arch rank parsed from the URL] → relies on electron-builder's `${arch}` in the artifact name. `--verify` fails the release if an installer is missing from `files[]` or misordered, so drift is loud.
- [`pyyaml` install now runs on every real release] → a PyPI outage fails `github-release` before anything is public; recover by re-running the job. Accepted (fail-closed).
- [npm is public before the metadata check runs] → unchanged by this change; a failing verify leaves a draft release, recoverable with the runbook, exactly as a failing Electron leg does today.
- [Cherry-picks drift from `develop`] → each picked commit is the same patch; the 0.12.1 release gate runs the full suite on the branch.
