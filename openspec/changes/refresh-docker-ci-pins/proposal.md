## Why

Tool versions that the docker image and the CI workflows pin by hand have fallen
behind. Nothing watches them: there is no Dependabot or Renovate config, a gap
`docs/security/deployment-process-supply-chain.md` records as SUP-01/SUP-04.

- `docker/Dockerfile` ARG pins, checked 2026-12-24:
  - `GH_VERSION` 2.62.0 (latest 2.108.0)
  - `JJ_VERSION` 0.24.0 (latest 0.48.0)
  - `ZROK_VERSION` 2.0.4 (latest 2.0.12)
  - `PI_DASHBOARD_SUBAGENTS_VERSION` 0.8.1 (latest 0.10.0). The workspace
    pins 0.9.0 in `packages/agent-teams-plugin/package.json`, so the harness
    tests an older producer than the workspace uses. No gate catches that
    drift.
  - `COREPACK_VERSION` 0.36.0 (latest 0.37.0)
- GitHub Actions use v4 of `actions/checkout`, `actions/setup-node`,
  `pnpm/action-setup`, `actions/upload-artifact`, `actions/download-artifact`
  and `actions/cache`. The current majors are v6 to v8. Runners already
  execute every JS action on Node 24 (Node 20 was removed 2026-09-23), so the
  bump is about staying on supported, patched releases, not the runtime.
  - `pnpm/action-setup` v6 is the first version to declare pnpm 11 support
    (v4 works today).
  - `astral-sh/setup-uv` v6 → v10.4.2. Since v8 it publishes no moving major
    tags, so it must be pinned to a full version. Since v8 it also defaults
    `enable-cache: auto`, which duplicates the explicit `actions/cache` uv
    step in `ci.yml` and `nightly-tests.yml`.
  - Pages actions: `upload-pages-artifact` v3 → v5, `configure-pages` v5 →
    v6, `deploy-pages` v4 → v5.
  - `jolteon-runtime.yml` pins v4 SHAs.
- Three main specs name an action major literally
  (`marketing-site` `deploy-pages@v4`, `ci-electron-on-demand-build`
  `upload-artifact@v4`, `ci-cd-pipeline` `action-gh-release@v2`), so any
  bump, manual or by Dependabot, contradicts them.

## What Changes

- Docker:
  - Bump `GH_VERSION`, `JJ_VERSION` (with a per-arch sha256 pin from the
    release API digest), `ZROK_VERSION` and `COREPACK_VERSION`.
  - Align `PI_DASHBOARD_SUBAGENTS_VERSION` and the `agent-teams-plugin` pin
    to 0.10.0, and drop the stale `…subagents@0.9.0`
    `minimumReleaseAgeExclude` entry (0.10.0 is past the age floor).
  - `scripts/verify-release-deps.mjs` gains a rule: the Dockerfile ARG must
    equal the workspace pin.
- Actions: move `checkout`, `setup-node`, `pnpm/action-setup`,
  `upload-artifact`, `download-artifact`, `cache` and the Pages actions to
  their current majors.
  - `setup-uv` is pinned at `v10.4.2` with `enable-cache: false`, because the
    explicit uv `actions/cache` step stays.
  - `jolteon-runtime.yml` keeps SHA pins, refreshed.
  - `softprops/action-gh-release` stays on v2. v3 fails the step on
    duplicate asset basenames, and `publish.yml` relies on v2's dedupe
    (`builder-debug.yml`, per-leg metadata). Moving it needs its own change.
  - `Vampire/setup-wsl@v7` and `github/codeql-action@v4` are already
    current.
- Make the three main-spec literals major-agnostic (`marketing-site`,
  `ci-electron-on-demand-build`). `ci-cd-pipeline`'s `@v2` literal stays true
  because softprops is not bumped.
- Make the one contract test that mutates live workflow text
  (`nightly-workflow-contract.test.ts:374-376`) match `upload-artifact@`
  without a version, so future bumps do not turn it red.
- Add `.github/dependabot.yml`:
  - `github-actions` and `docker` ecosystems
  - weekly, grouped, 7-day cooldown
  - `docker` covers every Dockerfile directory (`docker/`,
    `packages/document-converter/engine/`,
    `packages/video-transcription/parity/`, `packages/electron/scripts/`)
    and ignores `node` semver-major (Node 26 line).
  - npm stays manual; the `bump-runtime-security-advisories` procedure
    covers it.
- Exercise the workflows a PR does not run before merge:
  - Dispatch on the change branch: `ci-smoke.yml`, `ci-electron.yml`,
    `ci-e2e-plugin-lanes.yml`, `ci-gateway-platform.yml`, `nightly.yml`,
    `nightly-tests.yml`.
  - Dispatch `ci-e2e-browser.yml` too (its `merge-report` uses
    download-artifact v8; PR-event runs are `continue-on-error`).
  - `publish.yml`, `jolteon-runtime.yml`, `sync-release-version.yml`,
    `announce-release.yml` and `site-drift-check.yml` push, post or run only
    on release events, so they get manual post-merge checks with criteria.
  - `deploy-site.yml` runs automatically on merge, because the PR touches
    its file: that production Pages deploy is the check, with a criterion
    and a revert plan.
  - The same rule is documented for future Dependabot action-major PRs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ci-cd-pipeline`: new requirement — third-party action and base-image
  updates are proposed automatically (Dependabot).
- `marketing-site`: "Latest-release surface with auto-sync" names
  `actions/deploy-pages` without a pinned major.
- `ci-electron-on-demand-build`: "Artifact upload and retention" names
  `actions/upload-artifact` without a pinned major.

## Impact

- Files:
  - `docker/Dockerfile`, `docker/Dockerfile.AGENTS.md`, `docker/README.md`
    (zrok version)
  - `packages/agent-teams-plugin/package.json`, `pnpm-workspace.yaml`,
    `pnpm-lock.yaml`
  - `scripts/verify-release-deps.mjs` and its tests
  - every `.github/workflows/*.yml` using a bumped action
  - `.github/dependabot.yml` (new)
  - `packages/shared/src/__tests__/` (new Dependabot contract test, nightly
    contract fix)
  - `packages/shared/src/AGENTS.md` (near its 30 kB cap)
  - `docs/release-process.md` and
    `docs/security/deployment-process-supply-chain.md` (via DocScribe; SUP-01
    SHA pinning and SUP-04 npm/audit/CodeQL stay open, partly addressed)
- Harness: newer gh, jj and zrok; pi-dashboard-subagents 0.10.0 drives the
  L3 subagent specs.
- Risks: see design (release-only workflows, the `_smoke.yml` Alpine
  container on the Node 24 action runtime).
- Docs: none - CI and image tooling only, no end-user docs-site page changes
  (developer docs under `docs/` are updated via DocScribe).
- Mockup: skipped — no UI.

## Discipline Skills

- `security-hardening`: supply-chain pins and release-privileged workflows
  are the trust boundary this change edits.
- `doubt-driven-review`: action majors on release-only workflows cannot be
  tested on a PR; review them before they stand.
- `review-code`: before commit.
