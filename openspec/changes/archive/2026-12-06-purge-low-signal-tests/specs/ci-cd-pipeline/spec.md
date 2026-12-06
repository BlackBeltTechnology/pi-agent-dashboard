## MODIFIED Requirements

### Requirement: Release-gate runs lint+test+build and smoke before publish
The `publish.yml` workflow SHALL define a `release-gate` aggregate composed of two parallel jobs:
1. `ci-checks`: runs `pnpm install --frozen-lockfile && pnpm run lint && pnpm test && pnpm run build` on `ubuntu-latest` with Node.js 26. This is the full unit suite except the budget lane; unlike `ci.yml`, it applies no affected-test selection. It SHALL NOT run the budget lane defined by change `stabilize-blocking-test-lanes`: the `*.budget.test.*` files, which a vitest run collects only when `RUN_BUDGET_TESTS=1`. Plain `pnpm test` does not collect them. Plain `pnpm test` also skips slow-tier files (`scripts/test-selection/slow-tier.json`) unless `RUN_SLOW_TESTS=1`, so the `ci-checks` test step SHALL set `RUN_SLOW_TESTS: "1"` in its step `env`; its failed-test retry inherits it. A wall-clock or memory assertion that is not in a budget file still runs in `ci-checks`. `RUN_BUDGET_TESTS` and `test:budget` SHALL NOT appear outside full-line `#` comments in `publish.yml`, in any reusable workflow it calls through a local `uses:`, or in a root `package.json` script that those workflows run, directly or through `npm run`. Of the repo's scripts, configs and workflows, only the root `test:budget` script sets `RUN_BUDGET_TESTS` (change `stabilize-blocking-test-lanes`), so keeping both names off the release path keeps the lane off it.
2. `smoke`: invokes `_smoke.yml` via `uses: ./.github/workflows/_smoke.yml` with `ref: ${{ needs.resolve.outputs.ref }}`.

Both jobs SHALL declare `needs: [resolve]` so they fan out in parallel after version resolution. The `publish` job SHALL declare `needs: [resolve, ci-checks, smoke, tag-and-push]`. The `tag-and-push` `needs:` entry SHALL be tolerated when skipped (tag-push entry) through an explicit `if:` on the `publish` job that accepts a `skipped` `tag-and-push` result while still requiring the gate jobs to succeed (a skipped `needs:` blocks a dependent job that has no explicit `if:`).

#### Scenario: Release-gate fans out in parallel
- **WHEN** the publish workflow runs (either trigger)
- **THEN** `ci-checks` and `smoke` SHALL start in parallel after `resolve` completes
- **AND** neither SHALL declare `needs:` on the other

#### Scenario: ci-checks mirrors PR CI
- **WHEN** the `ci-checks` job runs as part of `release-gate`
- **THEN** it SHALL execute `pnpm install --frozen-lockfile`, `pnpm run lint`, `pnpm test`, `pnpm run build` in that order on Node.js 26 / `ubuntu-latest`
- **AND** `pnpm test` SHALL run the full suite except the budget lane, with no affected-test selection
- **AND** every slow-tier file SHALL be collected, because the test step sets `RUN_SLOW_TESTS: "1"`

#### Scenario: ci-checks does not run the budget lane
- **WHEN** the `ci-checks` job runs `pnpm test` with `RUN_BUDGET_TESTS` unset
- **THEN** no `*.budget.test.*` file SHALL be collected, and none of its code SHALL run
- **AND** cases gated on other variables that `pnpm test` does not set (for example `RUN_CI_SCENARIOS`) SHALL be skipped exactly as before this change

#### Scenario: smoke calls reusable workflow with resolved ref
- **WHEN** the `smoke` job runs as part of `release-gate`
- **THEN** it SHALL be a `uses: ./.github/workflows/_smoke.yml` reference
- **AND** SHALL pass `ref: ${{ needs.resolve.outputs.ref }}` (the sha for tag-push entry, or the branch HEAD sha at resolve time for workflow_dispatch entry)

#### Scenario: Publish job depends on both gate sub-jobs
- **WHEN** the publish workflow is parsed
- **THEN** the `publish` job's `needs:` array SHALL contain both `ci-checks` and `smoke` (or a single aggregate `release-gate` if implemented that way)
- **AND** if either sub-job fails, the `publish` job SHALL be skipped, not run
