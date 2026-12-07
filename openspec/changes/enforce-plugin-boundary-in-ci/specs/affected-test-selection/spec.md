# Spec Delta

## ADDED Requirements

### Requirement: Trigger-only tests are excluded from the always-run layer
A checked-in trigger-only list SHALL name test files that the always-run layer SHALL NOT select. Such a file SHALL still be selected by every other layer (graph, open edge, path literal, package fallback, trigger map), by `full` mode, or when it is itself in the diff. The selector's data contract test SHALL fail on a trigger-only entry naming a non-existent test file, or one also on the slow-tier manifest.

#### Scenario: Docs-only diff skips a trigger-only test
- **WHEN** `scripts/__tests__/check-flows-boundary.test.mjs` is trigger-only and the diff touches only `docs/architecture.md`
- **THEN** that file SHALL NOT be selected

#### Scenario: Plugin source change selects a trigger-only test
- **WHEN** the same file is trigger-only, the trigger map maps `packages/**` to it, and the diff touches `packages/goal-plugin/src/index.tsx`
- **THEN** that file SHALL be selected with layer `trigger-map`

#### Scenario: Trigger-only entry also on the slow tier
- **WHEN** a file is listed both as trigger-only and on the slow-tier manifest
- **THEN** the data contract test SHALL fail naming the file

#### Scenario: Stale trigger-only entry
- **WHEN** the trigger-only list names a test file that does not exist
- **THEN** the data contract test SHALL fail naming the entry

#### Scenario: Full mode still runs trigger-only tests
- **WHEN** the selection is `full`
- **THEN** every trigger-only file SHALL be selected

## MODIFIED Requirements

### Requirement: Tests without local dependencies run on every diff
In `affected` mode, every test file whose graph contains no local module SHALL be selected, whatever the diff contains, including documentation-only and OpenSpec-only diffs, except files on the trigger-only list. The set SHALL be computed from the graph, not hand-listed; the trigger-only list only subtracts from it. There SHALL be no mode that runs zero unit tests.

#### Scenario: Bundle budget test runs on an unrelated client change
- **WHEN** the diff touches only `packages/quota-plugin/src/client.tsx`
- **THEN** `packages/client/src/__tests__/mdi-chunk-size.test.ts` SHALL be selected

#### Scenario: OpenSpec-only diff still runs the always-run set
- **WHEN** the diff touches only files under `openspec/changes/`
- **THEN** the mode SHALL be `affected` and every test file with no local dependencies, other than trigger-only files, SHALL be selected

### Requirement: Every selection is auditable
Each selector run in CI SHALL write the following to the job summary:
- mode and reason;
- counts per selection layer (global, graph, open edge, always-run, path literal, package fallback, trigger map, slow-tier deselections, trigger-only skips);
- the unmapped, leaf-error and open-edge files;
- the share of selected files with no timing data.

It SHALL upload the full selection, including every selected file, the layer that selected it, and the shard assignments, as a workflow artifact.

#### Scenario: Summary on an affected run
- **WHEN** CI runs in `affected` mode
- **THEN** the job summary SHALL show the mode, reason and per-layer counts
- **AND** an artifact containing the selection JSON SHALL be attached to the run

#### Scenario: Trigger-only skips are counted
- **WHEN** an `affected` run leaves a trigger-only file unselected that the always-run layer would have selected
- **THEN** the summary SHALL count it under trigger-only skips and the selection JSON SHALL list it
