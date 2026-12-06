## ADDED Requirements

### Requirement: The default local lane runs no slow-tier file
`test:parallel` SHALL pass every entry of `scripts/test-selection/slow-tier.json` to vitest as a command-line `--exclude`, relative to the entry's owning project directory, unless `RUN_SLOW_TESTS === "1"`. The argument list SHALL come from `scripts/slow-tier-args.mjs`, which SHALL validate the manifest before reading the switch and SHALL exit non-zero on a missing or invalid manifest; `test:parallel` SHALL then fail without running vitest. Vitest configs SHALL NOT exclude slow-tier files.

#### Scenario: Coverage and watch keep the tier
- **WHEN** a developer runs `npm run test:coverage` or `npm run test:watch` with `RUN_SLOW_TESTS` unset
- **THEN** slow-tier files SHALL be collected, because neither script goes through `test:parallel`

#### Scenario: Local npm test skips the mutation harness
- **WHEN** a developer runs `npm test` with `RUN_SLOW_TESTS` unset and `slow-tier.json` lists `scripts/__tests__/async-semantics-mutation.test.mjs`
- **THEN** that file SHALL NOT execute

#### Scenario: Only "1" switches
- **WHEN** `scripts/slow-tier-args.mjs` runs with `RUN_SLOW_TESTS` set to `"true"`, `"0"` or `" 1"`
- **THEN** it SHALL print one `--exclude` per manifest entry

#### Scenario: A broken manifest fails closed
- **WHEN** `slow-tier.json` is absent, not an array of strings, names a path that does not exist, or names a path holding whitespace or a glob character, whatever the value of `RUN_SLOW_TESTS`
- **THEN** `pnpm run test:parallel` SHALL exit non-zero before vitest starts

#### Scenario: An empty manifest does not run the whole suite
- **WHEN** `slow-tier.json` is `[]` and a developer runs `pnpm run test:slow`
- **THEN** it SHALL exit non-zero without starting vitest

#### Scenario: The selector still sees slow-tier files
- **WHEN** the selector builds its test index from the root vitest config
- **THEN** every slow-tier file SHALL be in the index

### Requirement: Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS`
The `ci.yml` and `nightly-tests.yml` unit-shard vitest steps (both the enumerated and the `--shard` fallback branch), the test step of the `publish.yml` `ci-checks` job, the `test:slow` script and the enumeration children of `scripts/check-slow-tier-lane.mjs` SHALL set `RUN_SLOW_TESTS=1`. No other script, config or workflow step SHALL set it; `npm test`, `test:real-process`, `test:ci-scenarios` and `test:budget` SHALL NOT.

#### Scenario: An edited slow-tier file runs on its PR
- **WHEN** a pull request edits a slow-tier file and the selector assigns it to a unit shard
- **THEN** the shard SHALL execute it and `verify-executed` SHALL find it in the report

#### Scenario: The unenumerated fallback fails open
- **WHEN** PR selection is not enumerated and a shard runs `test:parallel --shard=N/4`
- **THEN** that shard SHALL collect slow-tier files like any other file

#### Scenario: The release gate runs every slow-tier file
- **WHEN** the `publish.yml` `ci-checks` job runs `pnpm test`, including its failed-test retry
- **THEN** every slow-tier file SHALL be collected

### Requirement: A blocking check proves the slow-tier exclusion
`scripts/check-slow-tier-lane.mjs` SHALL run without flags in the `ci` job of `ci.yml`. It SHALL exit 1, naming each path, when the set of files `vitest list --filesOnly` collects without the `slow-tier-args.mjs` arguments minus the set it collects with them differs from the manifest. It SHALL accept `--root <dir>` to check a fixture workspace.

#### Scenario: Path collision across projects
- **WHEN** the manifest lists `packages/a/src/__tests__/x.test.ts` and `packages/b/src/__tests__/x.test.ts` also exists outside the manifest
- **THEN** the check SHALL exit 1 naming `packages/b/src/__tests__/x.test.ts`

#### Scenario: Entry collected nowhere
- **WHEN** the manifest lists a tracked test file that no project collects
- **THEN** the check SHALL exit 1 naming the entry

#### Scenario: Clean tree passes
- **WHEN** the check runs on the repository
- **THEN** it SHALL exit 0

### Requirement: Slow-tier manifest entries satisfy the entry constraints
`scripts/check-slow-tier-lane.mjs` SHALL exit 1, naming the entry, when a `slow-tier.json` entry is not a tracked test file, is a `*.budget.test.*` file, is listed in `packages/server/vitest.real-process-files.ts`, or its source reads `RUN_CI_SCENARIOS`.

#### Scenario: A budget entry is refused
- **WHEN** the manifest lists a `*.budget.test.*` file
- **THEN** the check SHALL exit 1 naming the entry

#### Scenario: A gated entry is refused
- **WHEN** a manifest entry's source reads `process.env.RUN_CI_SCENARIOS`
- **THEN** the check SHALL exit 1 naming the entry

## MODIFIED Requirements

### Requirement: Real-process tests run in a dedicated low-concurrency phase
Server tests that spawn a real operating-system process under test SHALL be collected by a dedicated vitest project that is NOT part of the parallel unit run. Such processes include a keeper, a mock-pi, a wrapper, a signal-forwarding CLI, or a full server process whose outcome is observed through the process table, a socket, or a log file.

That project SHALL NEVER run concurrently with the parallel projects on the same machine. Locally it SHALL run after the parallel projects complete. In CI it MAY instead run on its own runner. It SHALL use at most two concurrent forks and a per-test and per-hook budget of 60 s.

The main server project SHALL exclude exactly the files the real-process project includes, plus `*.budget.test.*` files. A repo-lint test SHALL fail when a file is in both, when a server test file that is not a `*.budget.test.*` file is in neither, or when a test that spawns a process is added to the main project. A server `*.budget.test.*` file is in neither phase by design; the blocking budget lane check, not this lint, refuses one that the budget lane would not run. The single command `npm test` SHALL run both phases in sequence; its parallel phase skips slow-tier files unless `RUN_SLOW_TESTS=1` (requirement "The default local lane runs no slow-tier file").

#### Scenario: Keeper rotation test is not starved
- **WHEN** `npm test` runs on a loaded runner
- **THEN** `rpc-keeper/__tests__/keeper.test.ts` SHALL execute only after the parallel projects have finished
- **AND** at most one other real-process test file SHALL run concurrently with it

#### Scenario: CI runs the phase on its own runner
- **WHEN** CI selects any real-process test file
- **THEN** those files SHALL run in a job that executes no parallel-project tests
- **AND** that job SHALL use at most two concurrent forks

#### Scenario: A real-process test added to the main project is refused
- **WHEN** a new `packages/server/src/**/__tests__/*.test.ts` spawns a keeper or a mock-pi and is not listed in the real-process project
- **THEN** the repo-lint test SHALL fail naming the file

#### Scenario: A server budget file is in neither phase
- **WHEN** `packages/server/src/access/__tests__/ladder-perf.budget.test.ts` exists and is not listed in the real-process project
- **THEN** the repo-lint test SHALL pass
- **AND** neither phase SHALL collect it, and the blocking budget lane check SHALL count it as in the budget lane

#### Scenario: Single command still covers everything
- **WHEN** a developer runs `npm test`
- **THEN** every test collected by either phase SHALL have executed exactly once (absent a CI retry), except `*.budget.test.*` files, which neither phase SHALL collect, and slow-tier files, which the parallel phase skips unless `RUN_SLOW_TESTS=1`
