# Tasks

## 1. Platform-aware update-metadata merge (design D1, D2)

- [ ] 1.1 Rename `scripts/__tests__/merge-latest-mac.test.mjs` → `merge-latest-yml.test.mjs` and add failing cases: two Windows `latest.yml` legs in arm64-then-x64 order merge into one file with both `.exe` entries, x64 first, root `path`/`sha512` = the x64 entry; an unknown-arch entry sorts after arm64 keeping its relative order; the existing macOS cases (incl. `minimumSystemVersion` agreement) still hold. Verify the new cases fail against the current script.
- [ ] 1.2 `git mv scripts/merge-latest-mac.py scripts/merge-latest-yml.py`; add the stable arch-rank sort (x64 → 0, arm64 → 1, other → 2, parsed from the file URL) and basename-neutral messages. Verify `npx vitest run scripts/__tests__/merge-latest-yml.test.mjs` passes.
- [ ] 1.3 Update the script references: `publish.yml` macOS merge step, the `scripts/AGENTS.md` and `scripts/__tests__/AGENTS.md` rows, and rename the two sidecars (`merge-latest-yml.py.AGENTS.md`, `merge-latest-yml.test.mjs.AGENTS.md`) with a `See change: release-pipeline-followups-0-12` line. Verify `rg -n "merge-latest-mac" --glob '!openspec/changes/archive/**' --glob '!node_modules/**'` returns nothing outside historical CHANGELOG entries.

## 2. Windows merge and coverage gate in `github-release` (design D3)

- [ ] 2.1 Extend `packages/shared/src/__tests__/publish-workflow-contract.test.ts` with failing clauses: `github-release` has a step that runs `scripts/merge-latest-yml.py` over `electron-win32-*` `latest.yml` files, followed by a Windows coverage assertion step, both before the `softprops/action-gh-release` step. Verify the clauses fail on the current `publish.yml`.
- [ ] 2.2 Add `scripts/assert-win-update-coverage.mjs` (Node, no shell): compares the `.exe` names in the merged `latest.yml` `files[]` with the `PI-Dashboard-Setup-*.exe` files under the given artifact root; exits 1 with `::error::` naming the missing/extra names; exits 0 with a log line when there are no Windows installers. Cover it in `scripts/__tests__/assert-win-update-coverage.test.mjs` (match, missing arm64, extra entry, no Windows artifacts). Add its `scripts/AGENTS.md` row. Verify the test passes.
- [ ] 2.3 Add the two steps to `publish.yml` `github-release` (merge: 0–1 file → log and skip; coverage: `node scripts/assert-win-update-coverage.mjs .`). Verify the contract test from 2.1 passes, and `no-bash-on-windows` and the workflow-token-cache tests still pass.
- [ ] 2.4 Dry-run against real data: download the `electron-win32-x64` and `electron-win32-arm64` `latest.yml` files from run 47328843408 (or rebuild them from the v0.12.0 release installers), run the merge and coverage scripts locally on an `electron-win32-*` layout, and confirm with a small Node check that electron-updater's `findFile` (from `node_modules/electron-updater/out/providers/Provider.js`, with `process.arch` set to `x64` and to `arm64`) picks the matching installer for each arch.

## 3. Manual re-announce workflow (design D4)

- [ ] 3.1 Add failing contract clauses (in the workflow lint tests that already parse `.github/workflows/*.yml`): `announce-release.yml` has only `workflow_dispatch` with a required `tag` input, one job with `permissions: contents: read`, no cache, the input passed through `env` (no `${{ inputs.tag }}` inside a `run:` script), and it invokes `scripts/discord-release-announce.mjs`. Verify they fail before the file exists.
- [ ] 3.2 Write `.github/workflows/announce-release.yml` per design D4 (tag regex check, `gh release view … isDraft,isPrerelease` refusal, secret-unset skip, sparse checkout). Verify the 3.1 clauses pass and `actionlint` (if installed) reports nothing.
- [ ] 3.3 Run the `security-hardening` checklist on the workflow (input handling, secret exposure in logs, token scope) and record the outcome in this change's `design.md` D4. Verify no finding is left open.

## 4. Runbook (design D5, D6)

- [ ] 4.1 Add a "Finish a release by hand" subsection to the Recovery section of `.pi/skills/ci-troubleshoot/references/release-pipeline.md`: finish a draft release (`gh release upload`, `gh release edit --draft=false --latest`), run `scripts/assert-runtime-release.mjs`, dispatch `sync-release-version.yml` (with `-f correlation=…`) then `deploy-site.yml` on `develop`, dispatch `announce-release.yml`. Verify every command in it against `gh --help` / the workflow inputs.
- [ ] 4.2 Run `review-code` over groups 1–4 and fix findings; then commit to `develop` and verify CI on `develop` is green for the touched lanes.

## 5. Correct v0.12.0 Windows metadata (design D5)

- [ ] 5.1 Doubt-review the merged v0.12.0 `latest.yml` from 2.4 (`doubt-driven-review`): both installers listed with sha512/size equal to the release assets, x64 first. Save the current asset (`gh release download v0.12.0 -p latest.yml`) as the rollback copy.
- [ ] 5.2 Upload it with `gh release upload v0.12.0 latest.yml --clobber`; verify `gh release download v0.12.0 -p latest.yml` returns the merged file and the release is still published and latest.

## 6. Patch release 0.12.1 (design D6)

- [ ] 6.1 Create `release/v0.12.1` from `release/v0.12.0` and cherry-pick this change's commits from `develop`. Verify `git log release/v0.12.0..release/v0.12.1` shows only those commits and that #1253's files are absent.
- [ ] 6.2 Add CHANGELOG `[0.12.1]` (Fixed: gateway socket unbind never deletes a replacement socket; Windows auto-update serves each arch its own installer) and cut the release with the `release-cut` skill on that branch; merge the tag commit back into `develop`. Verify the tag is reachable from `origin/develop`.
- [ ] 6.3 Watch the Release run to completion without manual steps. Verify: every non-private workspace resolves at 0.12.1 on npm, `@blackbelt-technology/pi-dashboard-server@0.12.1` contains `inodeKeyOf` in `src/pi/gateway-socket-bind.ts`, the GitHub Release is published with one `latest.yml` listing both Windows installers, and `discord-announce` ran.
- [ ] 6.4 Dispatch `announce-release.yml` with `tag=v0.12.0` (the missed announcement) and verify the Discord post, or record why it was skipped.

## Workflow follow-up

- Archive the change with `ship-change` once 6.3 and 6.4 are done.
