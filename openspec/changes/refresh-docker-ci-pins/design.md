## Context

See proposal.md - Why. Release-note facts were checked 2026-12-24 via the GitHub
releases API, and the defaults via each action's README/`action.yml`:

| action | from → to | notes that matter here |
|---|---|---|
| `actions/checkout` | v4 → v7 | v5 Node 24 runtime (runner ≥ 2.327.1); v6 persists credentials to a separate file instead of `.git/config` |
| `actions/setup-node` | v4 → v7 | v5 auto-caches whenever `packageManager` is set; **v6 limits that to npm**; ours is pnpm, so at v7 caching behaviour is unchanged (never pin v5.x); v7 drops the dummy `NODE_AUTH_TOKEN` export |
| `pnpm/action-setup` | v4 → v6 | v5 Node 24; v6 declares pnpm 11 support |
| `actions/upload-artifact` | v4 → v7 | Node 24; same-generation download required |
| `actions/download-artifact` | v4 → v8 | v5 by-ID path fix (no `artifact-ids` use here); v8 fails on digest mismatch by default |
| `actions/cache` | v4 → v6 | Node 24, ESM, no input change |
| `astral-sh/setup-uv` | v6 → v10.4.2 | no moving major tags since v8; `enable-cache: auto` default |
| `softprops/action-gh-release` | stays v2 | v3 fails on duplicate asset names and unverified uploads; Dependabot ignores its major |
| Pages actions | `upload-pages-artifact` v3 → v5, `configure-pages` v5 → v6, `deploy-pages` v4 → v5 | read release notes during apply; exercised by the auto-run of `deploy-site.yml` on merge |

Code facts:
- Literal `@v4` in contract tests:
  - Only `nightly-workflow-contract.test.ts:374-376` mutates **live**
    workflow text (`_runtime-asset.yml` `uses: actions/upload-artifact@v4`).
  - The others are synthetic fixtures and stay valid as-is:
    - `workflow-token-cache-contract.test.ts:262,354-357,404,438-443`
    - `no-bash-on-windows.test.ts:639`
    - `site-deploy-workflow-contract.test.ts:435`
    - `publish-workflow-contract.test.ts:1215-1216`
    - `announce-release-workflow-contract.test.ts:81`
- Workflows no PR runs:
  - `ci-smoke`, `ci-electron`, `ci-e2e-plugin-lanes`
  - `nightly*`
  - `announce-release`, `deploy-site`, `site-drift-check`,
    `sync-release-version`, `publish`, `jolteon-runtime`
  - the callees `_smoke`, `_electron-build`, `_runtime-asset`
- `docker/Dockerfile` checksums:
  - gh: `:98-100`
  - zrok: `:53-56`
  - jj: no checksum file, but the releases API publishes a sha256 `digest`
    per asset.
- `scripts/verify-release-deps.mjs:535` already reads `docker/Dockerfile`
  (pi pin). It does not govern the subagents pin.
- Dockerfiles: `docker/Dockerfile`,
  `packages/document-converter/engine/Dockerfile`,
  `packages/video-transcription/parity/Dockerfile`,
  `packages/electron/scripts/Dockerfile.build`. `qa/` has none.

## Goals / Non-Goals

**Goals**
- Every bumped action on its current major.
- Spec text that survives future action bumps.
- A gate for harness/workspace subagent drift.

**Non-Goals**
- `softprops/action-gh-release` v3 (needs an asset-dedupe rework in
  `publish.yml`).
- SHA-pinning every workflow (a policy change).
- Dependabot for npm.
- Any implicit-cache rule for setup-node (at v6+ it auto-caches npm only; we
  use pnpm).

## Decisions

### D1 (durable) — Spec text names actions without a major

- **Context:** literal `@vN` in requirements turns every bump into a spec
  conflict. Once Dependabot proposes bumps weekly, that becomes constant
  noise.
- **Choice:** requirements name the action. The version lives in the
  workflow and in contract tests only where behaviour depends on it.
  `ci-cd-pipeline`'s softprops `@v2` stays until its own change.
- **Rejected:** bumping the literals to the new majors, which only defers
  the conflict.

### D2 — One sweep; setup-uv explicit

- Bump every action in one commit.
- `setup-uv` is pinned at `@v10.4.2` with `enable-cache: false`. The
  explicit `actions/cache` uv step keeps ownership of `UV_CACHE_DIR`.
- `jolteon-runtime.yml` gets SHAs from
  `gh api repos/<a>/git/ref/tags/<tag>`, with `# vX.Y.Z` comments.

### D3 — Dependabot shape

- `github-actions` + `docker`, weekly, grouped, `cooldown.default-days: 7`.
- `docker` ignores `node` semver-major.
- `github-actions` ignores `softprops/action-gh-release` semver-major.
- **Rule:** an action-major Dependabot PR gets the same dispatch checks as
  D5 before merge. This is documented in `docs/release-process.md`.

### D4 — Subagents alignment is gated

- `verify-release-deps.mjs` gains a rule: Dockerfile
  `PI_DASHBOARD_SUBAGENTS_VERSION` equals the exact
  `@blackbelt-technology/pi-dashboard-subagents` pin in every workspace
  manifest that declares it.

### D5 — Pre-merge dispatch for non-PR workflows; manual for pushing ones

- Dispatch on the change branch:
  - `ci-smoke.yml` (covers `_smoke.yml`)
  - `ci-electron.yml` (covers `_electron-build.yml` on all OS legs)
  - `ci-e2e-plugin-lanes.yml`, `ci-gateway-platform.yml`, `nightly-tests.yml`
  - `nightly.yml` (zero public writes by spec)
  - `ci-e2e-browser.yml` (dispatch, because PR-event runs are
    `continue-on-error`)
- `publish.yml`, `jolteon-runtime.yml`, `sync-release-version.yml`,
  `announce-release.yml` and `site-drift-check.yml` push, post or run on
  release events. They get manual post-merge checks with written criteria.
- `deploy-site.yml` auto-runs on merge.

## Risks / Trade-offs

- [checkout v6+ credential file breaks a later `git push`] → post-merge
  manual check on the next `sync-release-version` run that actually commits,
  and on the next prerelease tag.
- [download-artifact v8 digest enforcement] → keep the default `error`. A
  trip means a real re-upload problem; never set `ignore`.
- [`_smoke.yml` Alpine container with the new action majors] → the
  `ci-smoke.yml` dispatch exercises it. Node 24 is already the runtime for
  v4 too, so a failure is fixed in the container setup, not by pinning
  back.
- [`deploy-site.yml` deploys production Pages on merge with the new Pages
  actions] → the post-merge criterion checks the run and the live site;
  revert the workflow edit if it fails.
- [pi-dashboard-subagents 0.10.0 changes the wire shape] → the
  agent-teams-plugin upstream contract suites plus every L3 subagent spec.
- [jj 0.24 → 0.48 CLI drift] → no jj fixture exists. The harness smoke runs
  `jj --version` and `jj git init` in a temp dir, and the jj-dependent unit
  tests run.

- [setup-node v7 drops the dummy `NODE_AUTH_TOKEN` export; `publish.yml`
  `publish` uses `registry-url` plus OIDC] → task 5.2 reviews the job and
  pins the env if needed; the first prerelease tag is the live check.
- [Label-triggered `ci-e2e-browser` runs are `continue-on-error` on PRs] →
  the workflow is dispatched instead, so failures count.

## Migration Plan

Single PR. Dispatch the D5 workflows on the branch before merge; rollback =
revert. Manual post-merge checks follow `tasks.md` §6.

## Seams under test

- `nightly-workflow-contract.test.ts` (made version-agnostic): catches loss
  of the gated runtime-asset upload. Misses action runtime behaviour.
- The other workflow contract tests, unchanged: catch structural drift from
  the sweep.
- New Dependabot contract test (new, in `packages/shared/src/__tests__/`):
  catches a missing ecosystem, schedule, cooldown or Dockerfile directory,
  an npm entry, or a missing node-major ignore. Misses whether GitHub opens
  PRs.
- `verify-release-deps.mjs` new subagents rule: catches harness/workspace
  pin drift.
- Branch dispatch runs of the D5 workflows: catch action-runtime breaks
  that contract tests cannot see.
- Docker harness build plus smoke and L3 subagent specs: catch download,
  checksum, jj and subagents breaks.
