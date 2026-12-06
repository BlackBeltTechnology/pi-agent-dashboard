## MODIFIED Requirements

### Requirement: Slow-tier tests are a deliberate, visible deselection
A checked-in manifest SHALL list slow-tier test files. In both `affected` and `full` mode, removing slow-tier files SHALL be the last step: a slow-tier file SHALL be selected only when the file itself is in the diff, when the selector runs with `--include-slow-tier`, or when the selection is a failure-forced `full` (fail open). This applies even when the always-run, graph, open-edge, path-literal, package-fallback or trigger-map layer would select it. Only the `nightly-tests.yml` select step and the `workflow_dispatch` path of the `ci.yml` select step SHALL pass `--include-slow-tier`. Every slow-tier file deselected this way SHALL be listed in the audit output. A manifest entry naming a non-existent test file SHALL fail the selector's contract test. A file SHALL enter the manifest only with a measured isolated duration of at least 10 s (median of three warm runs), at least one executed assertion, and a project-relative path that matches no test file of another vitest project, all recorded in the change that adds it.

#### Scenario: Mutation harness deselected on a server change it reaches
- **WHEN** the diff touches a server module that `scripts/__tests__/async-semantics-mutation.test.mjs` reaches or names, and the manifest lists that file
- **THEN** that file SHALL NOT be selected in `affected` mode
- **AND** the audit output SHALL list it under slow-tier deselections

#### Scenario: Stale manifest entry
- **WHEN** the slow-tier manifest names a test file that does not exist
- **THEN** the selector's contract test SHALL fail naming the entry

#### Scenario: Global-input full on a PR skips the tier
- **WHEN** a pull request's diff touches a global input (forcing `full`) and no slow-tier file
- **THEN** the selection SHALL be `full` and SHALL contain no slow-tier file
- **AND** the audit output SHALL list every slow-tier file under slow-tier deselections

#### Scenario: Selector failure fails open
- **WHEN** the base ref cannot be resolved and the selector falls back to `full`
- **THEN** every slow-tier file SHALL be selected

#### Scenario: The nightly selects the whole tier
- **WHEN** `nightly-tests.yml` runs `select-affected-tests.mjs --full --include-slow-tier`
- **THEN** every slow-tier file SHALL be assigned to a unit shard

### Requirement: Maintainers can force a full run
A pull request carrying the label `ci:full` when a commit is pushed to it SHALL run in `full` mode. A `workflow_dispatch` run of the CI workflow SHALL always run in `full` mode. The `ci:full` label path SHALL pass the pull request's base (`--base` with `--merge-base`) to the selector, which SHALL resolve the diff in `full` mode when `--base` is given, so slow-tier files the pull request edits are selected; a diff that cannot be resolved makes the selection failure-forced (fail open). A `workflow_dispatch` run SHALL pass `--include-slow-tier`.

#### Scenario: Label forces full on the next push
- **WHEN** a pull request has the `ci:full` label and receives a new commit
- **THEN** CI SHALL run the full unit suite except slow-tier files the pull request does not edit

#### Scenario: Label-forced full keeps an edited slow-tier file
- **WHEN** a `ci:full` pull request edits `scripts/__tests__/async-semantics-mutation.test.mjs`, which the manifest lists
- **THEN** that file SHALL be selected

#### Scenario: Dispatch is full
- **WHEN** a maintainer dispatches the CI workflow on any branch
- **THEN** the mode SHALL be `full`
- **AND** every slow-tier file SHALL be selected
