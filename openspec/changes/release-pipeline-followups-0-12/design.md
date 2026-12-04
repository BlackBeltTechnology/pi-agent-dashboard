# Design: release-pipeline-followups-0-12

## Context

- `publish.yml` `github-release` downloads every `electron-*` artifact and uploads `electron-*/**/*` in one `softprops/action-gh-release@v2` call. softprops keys assets by basename. Two existing steps already defuse basename clashes: `builder-debug.yml` is deleted, and the two `latest-mac.yml` legs are merged by `scripts/merge-latest-mac.py`. Nothing handles the two Windows `latest.yml` legs.
- softprops creates the release as a draft, uploads, then publishes. A failed upload leaves a draft, so `runtime-release-assert`, `site-redeploy` and `discord-announce` (all `needs: github-release`, `if: result == 'success'`) are skipped.
- electron-updater 6.8.9 (the version in the lockfile), read from `node_modules/electron-updater/out`:
  - `Provider.getChannelFilePrefix()`: `-linux[-arch]` on Linux, `-mac` on darwin, `""` elsewhere. Windows uses a single `latest.yml` for every arch.
  - `findFile(files, "exe")` (used by `NsisUpdater.doDownloadUpdate`): keeps the `.exe` entries, returns the first whose URL contains `process.arch`, else the first `.exe`.
  - Installer names are `PI-Dashboard-Setup-<v>-x64.exe` and `PI-Dashboard-Setup-<v>-arm64.exe`; `"arm64"` does not contain `"x64"`, so matching is unambiguous.
- The `discord-announce` job posts with `scripts/discord-release-announce.mjs release.json <tag>` after `gh release view <tag> --json name,url,body`. The script already enforces chunking and `allowed_mentions: {parse: []}`.

## Goals / Non-Goals

**Goals:**
- One `latest.yml` per release that serves x64 and arm64 Windows clients their own installer, produced by CI with no hand work.
- A way to announce a release that was finished outside `publish.yml`.
- Ship the socket-unbind fix to npm in 0.12.1 without shipping #1253.

**Non-Goals:**
- Changing electron-updater, the NSIS build, or installer names.
- Re-running `publish.yml` jobs from the outside (a reusable "post-release" workflow). Site redeploy is already two dispatchable workflows; the runbook covers it.
- Fixing the macOS-Intel launch-smoke stall or v0.11.0's metadata (the latest release is what clients query; v0.11.0 is no longer served).

## Decisions

### D1. One platform-aware merge script, not a second copy

`scripts/merge-latest-mac.py` becomes `scripts/merge-latest-yml.py`. The merge core (dedupe `files[]` by URL, mirror `files[0]` into the legacy root `path`/`sha512`) is already platform-neutral. Platform behaviour:

- `minimumSystemVersion` agreement check: kept, applies whenever any leg carries the key (only macOS legs do).
- Message and error text name the file basename it was given instead of hard-coding `latest-mac.yml`.

Alternative considered: a sibling `merge-latest-win.py`. Rejected: two copies of the same dedupe/legacy-field logic drift, and the existing test already exercises the shared core.

### D2. Deterministic order: x64 first

After dedupe, `files[]` is stably sorted by arch rank parsed from the URL: `x64` → 0, `arm64` → 1, anything else → 2 (original order kept within a rank). The root `path`/`sha512` therefore point at x64.

Why: `findFile` falls back to the first `.exe` when no URL contains `process.arch` (e.g. `ia32`, or a future arch). x64 is the safe fallback: Windows on ARM runs x64 installers under emulation, x64 cannot run arm64. Today the merge inherits glob order, which is not a contract. The sort applies to macOS too; its updater picks by arch on its own, so the order change there is behaviour-neutral, and one rule is simpler than two.

### D3. Workflow wiring

In `github-release`, after "Drop builder-debug logs" and next to the macOS merge:

```mermaid
flowchart LR
  A[download electron-* artifacts] --> B[drop builder-debug.yml]
  B --> C[merge latest-mac.yml legs]
  B --> D[merge latest.yml legs in electron-win32-*]
  C --> E[assert macOS update gate]
  D --> F[assert Windows coverage]
  E --> G[assert metadata per installer]
  F --> G
  G --> H[softprops upload + publish]
```

- Windows merge: `find electron-win32-* -name latest.yml`; 0 or 1 file → no-op (log), 2+ → `python3 scripts/merge-latest-yml.py <paths…>`.
- Windows coverage assertion (new, Node, no bash dependency): the set of `.exe` basenames in the merged `latest.yml` `files[]` SHALL equal the set of `PI-Dashboard-Setup-*.exe` files under `electron-win32-*`. Mismatch → `::error::` and exit 1, before the upload, so a bad release never becomes public.
- The existing "Assert update metadata present for each installer" step stays as is.

### D4. `announce-release.yml`

- Trigger: `workflow_dispatch` only, input `tag` (string, required). No `release:` trigger (releases created by `GITHUB_TOKEN` cannot start runs anyway, see `site-redeploy`).
- One job, `ubuntu-latest`, `permissions: contents: read`, `timeout-minutes: 5`, no cache, sparse checkout of `scripts/discord-release-announce.mjs` only (same as `discord-announce`).
- The input reaches the shell only as `env: TAG: ${{ inputs.tag }}`; the step rejects anything not matching `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`.
- It reads `gh release view "$TAG" --json name,url,body,isDraft,isPrerelease` and refuses (exit 1, message) a draft or a prerelease, mirroring "Prerelease stays quiet".
- Secret unset → log and exit 0, same as `discord-announce`. Unlike `discord-announce` it is not `continue-on-error`: an operator dispatching it wants a red run when Discord rejects the post.
- `scripts/discord-release-announce.mjs` is reused unchanged, so chunking, titles and `allowed_mentions` stay identical.

Alternative considered: a `workflow_dispatch` path inside `publish.yml`. Rejected: `publish.yml` dispatch already means "cut a release" (`tag-and-push`), and mixing a second mode into it widens the blast radius of a mis-dispatch.

### D5. Fixing v0.12.0 in place

A one-off operator step, not CI: download both Windows artifacts' `latest.yml` from run 47328843408 (or rebuild the arm64 entry from the release's `PI-Dashboard-Setup-0.12.0-arm64.exe`: base64 sha512 + size), run the new merge script locally, check the result against the D3 coverage rule, keep a copy of the current asset, then `gh release upload v0.12.0 latest.yml --clobber`. This does not contradict "no second-stage workflow run SHALL edit the release": that clause binds workflows, and this is a recorded manual correction.

### D6. 0.12.1 branch

`release/v0.12.1` is cut from `release/v0.12.0` (`a97b44aeb`). It already holds the socket-unbind fix and the Windows bash-gate fix. This change's commits land on `develop` first, then are cherry-picked. CHANGELOG `[0.12.1]` lists the socket fix (Fixed) and the Windows auto-update fix (Fixed). The `release-cut` skill's bump/tag flow runs on that branch; the tag commit must also be merged back so it is reachable from `develop` (the release resolve gate requires it, as in v0.12.0).

## Risks / Trade-offs

- [x64 Windows clients on v0.11.0 hold an arm64 installer download that failed or was refused] → they keep running 0.11.0 and are offered 0.12.0/0.12.1 on the next check; no client action needed. Not verifiable from CI; noted in the CHANGELOG.
- [Replacing an asset on a published release while clients poll] → electron-updater re-reads `latest.yml` per check and verifies sha512 of the installer it downloads; a client mid-download keeps the entry it read. The swap is a single API call.
- [Arch rank parsed from the URL] → relies on electron-builder's `${arch}` in the artifact name. The coverage assertion (D3) fails the release if a renamed installer is missing from `files[]`, so drift is loud.
- [Cherry-picks drift from `develop`] → each picked commit is the same patch; the 0.12.1 release gate runs the full suite on the branch.
