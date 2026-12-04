# Test Plan — release-pipeline-followups-0-12

Stage: design   Generated: 2026-12-04

No clarifications open. Two would-be gaps were settled from the artifacts and repo precedent: a malformed `latest.yml` under `--verify` follows design D1's rule (exit 1, one `::error::` naming the file); the announce checks move into `scripts/announce-release.mjs` (design D4) so they are testable like `scripts/site-drift-decision.mjs`.

Fixture conventions: `<v>` = `0.12.0` unless stated. "Leg file" = an electron-builder `latest.yml` with one `files[]` entry, root `path`/`sha512`/`version`/`releaseDate`. Installer fixtures are small real files whose `size`/`sha512` are computed in the test.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | ci-cd "Windows metadata merges x64 and arm64 entries"; D2 | decision table (input order) | L1 | automated | arm64 leg file (releaseDate `T1`) then x64 leg file (releaseDate `T2`) | `merge-latest-yml.py arm64.yml x64.yml` | first path rewritten: `files[0].url` = `…-x64.exe`, `files[1].url` = `…-arm64.exe`; root `path`/`sha512` = x64 entry; root `releaseDate` = `T2`; second path deleted; exit 0 |
| E2 | D2 order-independence | decision table (input order) | L1 | automated | the E1 leg files | merge in x64-then-arm64 order, and in arm64-then-x64 order | the two merged files are byte-identical |
| E3 | D2 unknown arch | EP (arch partition) | L1 | automated | three leg files: `-arm64.exe`, `-ia32.exe`, `-x64.exe` (that input order) | merge | `files[]` order x64, arm64, ia32 |
| E4 | D2 macOS unchanged; electron-build "macOS build emits unified latest-mac.yml" | regression (golden) | L1 | automated | the existing macOS fixtures (arm64 first, `minimumSystemVersion` agreeing) | merge with the new script | output byte-identical to the pre-change script's output for the same argv (golden captured before 2.2) |
| E5 | D1 dedupe | EP | L1 | automated | two Windows leg files listing the same `-x64.exe` URL plus one arm64 | merge | exactly one x64 entry and one arm64 entry |
| E6 | D1 verify, no Windows installers | BVA (zero installers) | L1 | automated | two dirs with no `.exe` and no `latest.yml` | `--verify missing/latest.yml --version 0.12.0 d1 d2` | exit 0; stdout names "no Windows installers" |
| E7 | release-notes "Malformed tag input is rejected before use" | EP + BVA on tag format | L1 | automated | `TAG` ∈ {`v0.12.0`, `v10.0.1`, `v0.12.1-rc.1`} (valid) and {``, `0.12.0`, `v0.12`, `v0.12.0;id`, `v0.12.0 `, `v0.12.0\n`} (invalid); stub `gh` logs argv | `node scripts/announce-release.mjs` | invalid: exit 1, stub log empty; valid: stub log contains `gh release view <TAG>` |
| E8 | D3 merge/verify steps, no Windows artifacts | state (empty glob) | ci | automated | temp dir with only `electron-linux-x64/` | the two Windows `run:` blocks extracted from `publish.yml`, executed with bash ≥ 4 under `set -euo pipefail` | both exit 0; merge logs `0 latest.yml found`; verify logs `nothing to verify` |
| E9 | D3 merge + verify happy path | state (two legs) | ci | automated | `electron-win32-x64/{latest.yml,PI-Dashboard-Setup-0.12.0-x64.exe}`, same for arm64, `RELEASE_VERSION=0.12.0` | the two `run:` blocks in order | exactly one `latest.yml` remains under `electron-win32-*`; verify exits 0 |

### Performance

No performance requirement in the change. The only cost added is hashing two installers (~280 MB each) in `--verify`, inside a job with no stated budget.

### Frontend-quirk

None (no UI surface).

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | ci-cd "Merged Windows metadata is verified against the installers" | fault injection (missing entry) | L1 | automated | merged file lists only `-x64.exe`; both `.exe` on disk | `--verify` | exit 1; `::error::` names `PI-Dashboard-Setup-0.12.0-arm64.exe` |
| X2 | same | fault injection (extra entry) | L1 | automated | file lists x64 + arm64; only x64 `.exe` on disk | `--verify` | exit 1; `::error::` names the arm64 entry as having no installer |
| X3 | same | fault injection (checksum) | L1 | automated | arm64 entry `sha512` altered by one character | `--verify` | exit 1; `::error::` names arm64 and `sha512` |
| X4 | same | fault injection (size) | L1 | automated | x64 entry `size` + 1 | `--verify` | exit 1; `::error::` names x64 and `size` |
| X5 | same | fault injection (version) | L1 | automated | valid merged file, root `version: 0.12.0` | `--verify --version 0.12.1` | exit 1; `::error::` names expected `0.12.1` and found `0.12.0` |
| X6 | same | fault injection (order) | L1 | automated | valid entries, arm64 first, root = arm64 | `--verify` | exit 1; `::error::` names the order |
| X7 | same | fault injection (legacy root) | L1 | automated | x64 first, root `path` = arm64 url | `--verify` | exit 1; `::error::` names root `path` |
| X8 | same | fault injection (metadata absent) | L1 | automated | both `.exe` on disk, no `latest.yml` | `--verify missing/latest.yml …` | exit 1; `::error::` names the missing file |
| X9 | D1 one `::error::` per problem | fault injection (corrupt YAML) | L1 | automated | `latest.yml` containing `files: [` (truncated) | `--verify` | exit 1; output contains `::error::` naming the file (not only a Python traceback) |
| X10 | ci-cd "Merged Windows metadata is verified…"; R2 ordering | mutation of the contract | L1 | automated | `publish.yml` parsed by `publish-workflow-contract.test.ts` | contract test run; then with the verify step moved after the softprops step (in-memory copy) | real file: passes; mutated copy: the clause fails naming `github-release` |
| X11 | release-notes "Draft, prerelease or missing release is refused" | fault injection (gh abort) | L1 | automated | stub `gh release view` exits 1 (`release not found`); webhook = local HTTP stub | `node scripts/announce-release.mjs` with `TAG=v0.12.0` | exit 1; output contains `not found or still a draft`; HTTP stub received 0 requests |
| X12 | same, prerelease, secret unset | decision table (prerelease × secret) | L1 | automated | stub returns `{isDraft:false,isPrerelease:true,…}`; `DISCORD_WEBHOOK_URL` unset | run script | exit 1; output contains `prerelease`; 0 requests |
| X13 | same, draft visible | decision table (draft) | L1 | automated | stub returns `isDraft:true`; webhook set | run script | exit 1; output contains `draft`; 0 requests |
| X14 | release-notes "Secret unset skips cleanly" | decision table (published × secret unset) | L1 | automated | stub returns a published, non-prerelease release; webhook unset | run script | exit 0; output contains a skip message; 0 requests |
| X15 | release-notes "Release finished outside publish.yml is announced" | happy path through real announce script | L1 | automated | stub returns name `v0.12.0`, url, body ≤ 4000 chars; webhook = local stub returning 204 | run script | exit 0; stub received 1 POST whose embed title is `Released v0.12.0` and `allowed_mentions` = `{parse: []}`; stub `gh` argv never contains the webhook |
| X16 | release-notes "Discord failure turns the run red without leaking the webhook" | fault injection (HTTP 500) | L1 | automated | webhook stub at `http://127.0.0.1:<port>/api/webhooks/1/SECRETTOKEN` returns 500 body `boom` | run script | exit ≠ 0; output contains `500` and `boom`; output does not contain `SECRETTOKEN` |
| X17 | release-notes "Workflow holds no write permission"; "Malformed tag input…" (env only) | static contract | L1 | automated | `.github/workflows/announce-release.yml` | `announce-release-workflow-contract.test.ts` | triggers exactly `workflow_dispatch` with required `tag`; job `permissions` exactly `{contents: read}`; no cache key, no `continue-on-error`; no `run:` contains `${{ inputs.`, `${{ github.event.inputs.` or `${{ secrets.`; the step runs `node scripts/announce-release.mjs`; `workflow-token-cache-contract.test.ts` still passes |

### Manual / release observation

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | D5; electron-build "Operator corrects the metadata of a published release" | operator check on live release | — | manual-only | merged v0.12.0 `latest.yml` (task 1.1) | electron-updater `findFile` called with `process.arch` = `x64` / `arm64` (task 1.2), then upload (1.3) | x64 → `-x64.exe`, arm64 → `-arm64.exe`; downloaded asset `cmp`-equal to the merged file; latest release still `v0.12.0` |
| M2 | D3 against real CI artifacts | one-off dry run | — | manual-only | fresh run 47328843408 Windows artifacts | D3 blocks with bash ≥ 4 (task 3.3) | one `latest.yml`; verify exit 0; with one sha512 corrupted, exit 1 |
| M3 | R1/R4 in production | release observation | — | manual-only | `v0.12.1` tag on `release/v0.12.1` | Release run | completes with no manual step; npm 0.12.1 server tarball contains `inodeKeyOf`; one `latest.yml` x64-first; `discord-announce` ran |
| M4 | release-notes ADDED requirement, live | live dispatch | — | manual-only | `tag=v0.12.0` | dispatch `announce-release.yml` | green run and a Discord post, or a logged skip when the secret is unset |
| M5 | R1 on real clients | hardware | — | manual-only | a Windows x64 and a Windows-on-ARM machine with the arm64 build of 0.12.0 installed | "Check for updates…" once 0.12.1 is out | x64 downloads `PI-Dashboard-Setup-0.12.1-x64.exe`, ARM downloads `-arm64.exe` (from `%APPDATA%` updater log) |

---

## Coverage summary

- Requirements covered: ci-cd MODIFIED (2 new scenarios) · electron-build MODIFIED (Windows + operator scenarios) · release-notes ADDED (6 scenarios) · design D1–D5: all; D6 via M3.
- Scenarios by class: edge 9 · perf 0 · frontend 0 · error 17 · manual 5
- Scenarios by level: L1 24 · ci 2 · — 5
- Scenarios by disposition: automated 26 · manual-only 5

## New infra needed

- A bash ≥ 4 run-block executor for E8/E9: extract the two `github-release` `run:` blocks from `publish.yml` and run them in a temp dir. CI runners have bash 5; on macOS dev machines (bash 3.2) the test skips locally and is required under CI, the same pattern `merge-latest-mac.test.mjs` uses for pyyaml.
