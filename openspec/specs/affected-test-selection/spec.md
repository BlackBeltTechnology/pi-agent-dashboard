# affected-test-selection Specification

## Purpose
Decides which vitest test files CI runs for a given diff. Selection follows the real module graph, fails safe to a full run whenever it cannot justify a narrower one, and leaves an auditable record of what it skipped.

## Requirements

### Requirement: Selection is computed from a base ref and yields a mode, a reason, and shard assignments
The selector SHALL take a git base ref and the checked-out tree. It SHALL collect test files from the root vitest config **and** the real-process config. It SHALL NOT set `RUN_BUDGET_TESTS`, so those configs do not collect budget files. It SHALL produce:
- a mode, `full` or `affected`;
- a human-readable reason;
- the selected test files, split into the parallel phase and the real-process phase;
- the parallel-phase files assigned to a fixed number of shards;
- a flag for whether the packaging scenarios are required;
- the budget-lane files: every git-tracked budget file, that is a `*.budget.test.*` name ending in a JavaScript or TypeScript extension (a snapshot or other non-code file is not one), found by a filename scan, in every mode.

Budget-lane files SHALL NOT be assigned to a unit shard, the real-process set or the packaging-scenario set. Only the nightly budget job consumes the budget-lane list. The budget-lane list SHALL NOT depend on vitest enumeration, so it is the same when the selector cannot enumerate tests.

The diff SHALL be computed without rename detection, so that both the old and new path of a rename, and every deleted path, count as changed. Given the same tree, the same frozen-lockfile install, and the same base ref, the output SHALL be identical.

#### Scenario: Deterministic output
- **WHEN** the selector runs twice on the same tree and install against the same base ref
- **THEN** both runs SHALL produce identical mode, reason, file sets and shard assignments

#### Scenario: Real-process files are routed to their own phase
- **WHEN** a diff touches a module reached by `packages/server/src/rpc-keeper/__tests__/keeper.test.ts`, a real-process test collected only by the real-process config
- **THEN** that file SHALL be listed in the real-process set and in no parallel shard

#### Scenario: Budget files never land in a shard
- **WHEN** another layer selects `packages/kb-plugin/src/server/__tests__/kb-search-perf.budget.test.ts`, or the mode is `full`
- **THEN** that file SHALL be in no unit shard, no real-process set and no packaging-scenario list
- **AND** it SHALL be listed in the budget-lane files

#### Scenario: Budget files are listed without enumeration
- **WHEN** the selector falls back to a full run because it could not enumerate tests
- **THEN** the budget-lane list SHALL still name every tracked budget file

#### Scenario: Rename counts both sides
- **WHEN** the diff renames `packages/p/src/a.ts` to `packages/p/src/b.ts`
- **THEN** both paths SHALL be treated as changed

### Requirement: Global inputs force a full run
The selector SHALL choose `full` when the diff touches any global input. Global inputs are:
- the lockfile;
- the root `package.json`;
- any vitest config file;
- the shared worker-target module;
- any `tsconfig*.json`;
- any file a vitest project declares as `setupFiles` or `globalSetup`;
- the selector itself;
- the selection data files that decide selection (trigger map, covered-elsewhere list, slow-tier manifest).

The shard timing data SHALL NOT be a global input, because it affects only shard balance and never which files run.

#### Scenario: Lockfile change
- **WHEN** the diff contains `pnpm-lock.yaml`
- **THEN** the mode SHALL be `full` and the reason SHALL name `pnpm-lock.yaml`

#### Scenario: Project setup file change
- **WHEN** the diff contains a file listed in any vitest project's `setupFiles`
- **THEN** the mode SHALL be `full`

#### Scenario: Timing data change
- **WHEN** the diff touches only the shard timing data file
- **THEN** the mode SHALL NOT be forced to `full` by that file

### Requirement: A test file is selected when it or any local module it reaches changed
In `affected` mode a test file SHALL be selected when:
- the test file itself is in the diff; or
- any module reachable from it through static or dynamic imports is in the diff.

Modules under `node_modules` are not followed. Cross-package imports that resolve to a workspace package's source SHALL be followed.

#### Scenario: Direct source change
- **WHEN** the diff contains `packages/client/src/components/editor-pane/EditorFileTree.tsx`
- **THEN** `packages/client/src/components/editor-pane/__tests__/EditorFileTree.test.tsx` SHALL be selected

#### Scenario: Cross-package reach
- **WHEN** the diff contains a module under `packages/shared/src/` that a client test imports transitively
- **THEN** that client test SHALL be selected

#### Scenario: Unrelated test is not selected
- **WHEN** a test file with local dependencies reaches no changed module, is itself unchanged, and no other layer selects it
- **THEN** that test file SHALL NOT be selected

### Requirement: A module that fails to transform does not hide its importers
When a module in a test file's graph cannot be transformed or resolved, the selector SHALL treat that module as a leaf and SHALL keep walking the rest of the graph. It SHALL record the module and its error in the audit output. It SHALL NOT abort the selection, and SHALL NOT drop the test file's other dependencies.

#### Scenario: Unresolvable third-party entry
- **WHEN** `packages/client/src/components/editor-pane/monaco-setup.ts` fails to transform because `monaco-editor` has no resolvable entry
- **THEN** a test that reaches `SettingsPanel.tsx` through a graph that also contains `monaco-setup.ts` SHALL still be selected when `SettingsPanel.tsx` changes
- **AND** the audit output SHALL list `monaco-setup.ts` as a leaf error

### Requirement: Modules with non-literal dynamic imports widen selection to their package
When a module in a test file's graph contains a dynamic import whose specifier is not a string literal, the selector SHALL treat that module as an open edge. In `affected` mode, that test file SHALL be selected whenever any file under the open-edge module's package changes. Open-edge modules SHALL be listed in the audit output.

#### Scenario: Computed import
- **WHEN** a test's graph contains `packages/p/src/loader.ts`, which calls `import(someVariable)`, and the diff touches any file under `packages/p/`
- **THEN** that test SHALL be selected

### Requirement: Tests without local dependencies run on every diff
In `affected` mode, every test file whose graph contains no local module SHALL be selected, whatever the diff contains, including documentation-only and OpenSpec-only diffs, except files on the trigger-only list. The set SHALL be computed from the graph, not hand-listed; the trigger-only list only subtracts from it. There SHALL be no mode that runs zero unit tests.

#### Scenario: Bundle budget test runs on an unrelated client change
- **WHEN** the diff touches only `packages/quota-plugin/src/client.tsx`
- **THEN** `packages/client/src/__tests__/mdi-chunk-size.test.ts` SHALL be selected

#### Scenario: OpenSpec-only diff still runs the always-run set
- **WHEN** the diff touches only files under `openspec/changes/`
- **THEN** the mode SHALL be `affected` and every test file with no local dependencies, other than trigger-only files, SHALL be selected

### Requirement: Tests that name a changed location by path literal are selected
A location is either a top-level repository entry, such as `openspec` or `.github`, or a workspace package directory, such as `packages/server`. A literal that equals a top-level entry name counts as naming it, so a path built as `path.join(root, "openspec")` counts.

The selector SHALL scan every test file's source for string literals that equal a location or begin with `<location>/`. In `affected` mode, a test file SHALL be selected when any changed file lies within a location that its source names this way. The selector SHALL treat this scan as a heuristic that adds tests and SHALL NOT use it to remove any.

#### Scenario: Cross-package reader
- **WHEN** a test under `packages/client/` contains the literal `"packages/server/src/cli.ts"` and the diff touches `packages/server/src/cli.ts`
- **THEN** that test SHALL be selected

#### Scenario: Import-bearing reader of OpenSpec content
- **WHEN** `scripts/__tests__/check-conventions.test.mjs` contains a literal beginning `openspec/` and the diff touches only `openspec/changes/x/proposal.md`
- **THEN** that test SHALL be selected

### Requirement: Files inside a package that no test graph reaches fall back to their package
No path under `packages/` SHALL be ignorable. When a changed file lives under `packages/<p>/` and no test graph reaches it, the selector SHALL select two sets:
- every test file under `packages/<p>/`;
- every test file whose graph contains any module under `packages/<p>/`.

Examples of such files are a stylesheet, a JSON data file, Markdown read by a test, a fixture, a module loaded at runtime by path, or a type-only module. A change to `packages/<p>/package.json` SHALL select the same set and SHALL NOT force a full run.

#### Scenario: Stylesheet change
- **WHEN** the diff touches only `packages/client/src/index.css`
- **THEN** every test file under `packages/client/` SHALL be selected

#### Scenario: Markdown inside a package
- **WHEN** the diff touches only a `SKILL.md` under `packages/extension/`
- **THEN** every test file under `packages/extension/` SHALL be selected

#### Scenario: Package manifest is scoped
- **WHEN** the diff touches `packages/roles-plugin/package.json` and no global input
- **THEN** the mode SHALL be `affected`, not `full`
- **AND** the tests of `packages/roles-plugin/` and every test whose graph enters it SHALL be selected

### Requirement: Files outside packages are classified by checked-in data, and unknown files force a full run
Two checked-in files classify changed files that are outside `packages/`, that no test graph reaches, and that are not test files:
- a **trigger map**: path globs mapped to test-file globs. A match selects those tests.
- a **covered-elsewhere list**: top-level locations only (e.g. `docs`, `openspec`, `.github`), whose vitest readers are all selected by the always-run or path-literal layers. A match contributes nothing further. Because entries are whole top-level locations, the path-literal layer matches any reader that names the location as a string literal, including as a separate path segment.

A file matching neither SHALL force `full`.

#### Scenario: Unmapped root data file
- **WHEN** the diff touches a root-level file that is in no graph, not in the trigger map, and not in the covered-elsewhere list
- **THEN** the mode SHALL be `full` and the reason SHALL name the file

#### Scenario: Mapped file selects its tests
- **WHEN** the diff touches `scripts/z-layer-baseline.json` and the trigger map maps it to the z-layer tests
- **THEN** those tests SHALL be selected and that file SHALL NOT force `full`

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

### Requirement: Packaging scenarios run on every diff that is not OpenSpec-only
The selector SHALL require the packaging scenarios unless every changed file lies under `openspec/`. Shipped files include root documentation that the root package publishes, so any other diff can change a packed file set.

The packaging scenarios are the test files gated on `RUN_CI_SCENARIOS`, located by scanning test sources. They SHALL run only in the packaging-scenarios job, under `RUN_CI_SCENARIOS=1`. They SHALL NOT be assigned to a unit shard or the real-process job, where their gated assertions would skip. On pull requests and pushes, only those files SHALL run in that job, not the whole `scripts` project.

#### Scenario: Source-only diff still runs packaging scenarios
- **WHEN** the diff touches only `packages/client/src/App.tsx`
- **THEN** the packaging-scenarios flag SHALL be true

#### Scenario: Root documentation diff runs them
- **WHEN** the diff touches only the root `AGENTS.md`
- **THEN** the packaging-scenarios flag SHALL be true

#### Scenario: OpenSpec-only diff skips them
- **WHEN** the diff touches only files under `openspec/`
- **THEN** the packaging-scenarios flag SHALL be false

#### Scenario: Gated files never land in a unit shard
- **WHEN** another layer selects `scripts/__tests__/root-packaging.test.mjs`
- **THEN** it SHALL be assigned only to the packaging-scenarios job

### Requirement: Selector failure means a full run
When the selector cannot compute a selection, the result SHALL be mode `full` with a reason naming the failure. Causes include an unreachable base ref, an all-zero push `before` SHA, a `before` SHA that is not an ancestor of the head, a vitest startup error, or an internal exception. It SHALL NOT exit in a way that lets CI run fewer tests.

#### Scenario: New branch push
- **WHEN** the base ref is the all-zero SHA
- **THEN** the mode SHALL be `full`

#### Scenario: Force-push
- **WHEN** the push `before` SHA is not an ancestor of the pushed head
- **THEN** the mode SHALL be `full`

#### Scenario: Base ref missing
- **WHEN** the base ref cannot be resolved in the checkout
- **THEN** the mode SHALL be `full` and the reason SHALL name the ref

### Requirement: Every shard proves it ran what it was assigned
Each unit shard, the real-process job, the packaging-scenarios job, the macOS and Windows pool jobs, and the nightly budget job SHALL compare the test files its vitest run actually executed against the files the selector assigned to it. It SHALL fail when any assigned file did not execute. The budget job SHALL also fail when an assigned file reports no executed case or any skipped case, so that an environment gate cannot turn a budget file into a silent pass. Every job SHALL apply that same strict rule to any assigned file on the checked-in environment-gated list (the pytest wrappers, the footage-redaction suite and the Blender real-runtime suites). A shard with no assigned files SHALL skip vitest and succeed. The budget job SHALL instead run vitest also when no file is assigned to it, so that it always uploads a report and an empty lane is green.

#### Scenario: Path mismatch is caught
- **WHEN** an assigned file does not match vitest's collected file (e.g. a path-form mismatch)
- **THEN** the shard SHALL fail naming the unexecuted file

#### Scenario: Empty shard
- **WHEN** the selector assigns no files to a shard
- **THEN** that shard SHALL run no vitest and SHALL succeed

#### Scenario: An empty budget lane is green
- **WHEN** the selector lists no budget-lane files
- **THEN** the nightly budget job SHALL succeed and upload its report
- **AND** the nightly report SHALL NOT list the budget job as having no report

#### Scenario: A skipped budget case fails the budget job
- **WHEN** the blender budget file runs in the budget job and its cases skip because the real Blender runtime is unavailable
- **THEN** the budget job SHALL fail naming that file

#### Scenario: A skipped environment-gated case fails any lane
- **WHEN** a Blender real-runtime suite is assigned to the Windows pool job or a unit shard and its cases skip because the Blender runtime is unavailable
- **THEN** that job SHALL fail naming the file

#### Scenario: A skipped pytest wrapper fails its shard
- **WHEN** a pytest wrapper is assigned to a unit shard and it skips
- **THEN** the shard SHALL fail naming the wrapper

#### Scenario: A skipped footage-redaction encode fails its shard
- **WHEN** the footage-redaction suite is assigned to a unit shard and its real-encode case skips because ffmpeg is missing
- **THEN** the shard SHALL fail naming the suite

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

### Requirement: Every test-bearing workspace package is collected
Every workspace package that contains vitest test files outside `node_modules/`, `dist/` and `out/` SHALL be collected by a root vitest project, or SHALL be listed on an explicit exclusion list with a reason. A repo-lint test SHALL fail naming any package that is neither.

As of this change, the uncollected test-bearing packages are `apple-tools`, `dashboard-plugin-skill`, `hermes-memory-plugin`, `pi-forms-bpmn`, `quota-plugin` and `electron`. Each SHALL end up either collected or excluded with a reason; `electron` is excluded because only its build-contract config runs under the root runner. A collected package SHALL NOT satisfy this requirement by skipping its failing test files.

#### Scenario: Uncollected package
- **WHEN** a package under `packages/` contains `*.test.ts` files and is neither in root `projects` nor on the exclusion list
- **THEN** the repo-lint test SHALL fail naming the package

#### Scenario: quota-plugin is collected
- **WHEN** the root vitest config is loaded
- **THEN** `packages/quota-plugin` SHALL be among its projects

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

### Requirement: OS-bound packages are also assigned to a macOS and Windows pool
A checked-in OS-pool manifest SHALL name workspace packages whose tests must also run on macOS and Windows, and the files whose change alone must run them. When any test file of a manifest package is selected, or a listed file changed, the OS pool SHALL hold every non-budget, non-slow-tier test file of that package. Selected files still go to the unit shards as usual. The selection SHALL carry the OS-pool file list and one flag stating whether it is non-empty.

#### Scenario: A Blender change runs the whole package on macOS and Windows
- **WHEN** the diff reaches one test file under `packages/blender/`
- **THEN** that file SHALL be assigned to a unit shard
- **AND** the OS pool SHALL hold every non-budget test file under `packages/blender/`, and the OS-pool flag SHALL be true

#### Scenario: A CI-workflow-only change runs the OS pool
- **WHEN** the diff changes only `.github/workflows/ci.yml`
- **THEN** the OS pool SHALL hold every non-budget test file under `packages/blender/`

#### Scenario: An unrelated change leaves the OS pool empty
- **WHEN** the diff reaches no test file of a manifest package
- **THEN** the OS pool SHALL be empty and its flag SHALL be false

#### Scenario: Budget files never enter the OS pool
- **WHEN** the selector runs in `full` mode
- **THEN** the OS pool SHALL hold every test file of every manifest package except `*.budget.test.*` files and slow-tier files the run deselected

### Requirement: Unreadable selection data never empties the OS pool
When the selector cannot read its checked-in data files, it SHALL set the OS-pool flag true, and the OS pool SHALL hold the non-budget test files of `packages/blender/`, found by scanning file names.

#### Scenario: A broken manifest still runs macOS and Windows
- **WHEN** a pull request makes `os-pool.json` unreadable
- **THEN** the run SHALL be `full` with the OS-pool flag true, and both pool jobs SHALL run

### Requirement: An unenumerated selection still fills the OS pool
When the selector cannot enumerate test files, it SHALL fill the OS pool by scanning file names under the manifest packages, budget files excluded, and SHALL set the OS-pool flag true. An OS-pool job SHALL run only its listed files and SHALL never fall back to running the whole suite.

#### Scenario: Selector failure runs the Blender suites on every OS
- **WHEN** the selection is not enumerated
- **THEN** the OS-pool flag SHALL be true and the OS pool SHALL list the non-budget test files under `packages/blender/`
- **AND** the OS-pool jobs SHALL run exactly those files

### Requirement: An empty OS pool starts no runner
The macOS and Windows pool jobs SHALL run only when the OS-pool flag is true. When it is false, neither job SHALL start a runner.

#### Scenario: No macOS minutes on an unaffected pull request
- **WHEN** a pull request's selection leaves the OS pool empty
- **THEN** the macOS and Windows pool jobs SHALL be skipped without starting a runner

### Requirement: Python quick-tier suites run as selected pool tests
Each workspace package that owns quick-tier pytest suites SHALL have a vitest test file inside that package that runs those suites. That file SHALL fail when pytest fails or reports any skipped test. Deep-tier pytest files SHALL be deselected through an explicit allow-list. The file SHALL be selected by the existing layers like any other test of its package, and SHALL NOT be selected by the always-run layer.

#### Scenario: A Python-only edit selects its package's pytest wrapper
- **WHEN** the diff changes only a `.py` file under `packages/music-production/`
- **THEN** the music-production pytest wrapper SHALL be selected and assigned to a unit shard

#### Scenario: An unrelated diff does not run pytest
- **WHEN** the diff touches no file in a package that owns pytest suites and no global input
- **THEN** no pytest wrapper SHALL be selected

#### Scenario: A pytest failure fails the shard
- **WHEN** an assigned pytest wrapper runs and pytest reports a failing test
- **THEN** the wrapper SHALL fail and its shard SHALL fail

#### Scenario: A pytest skip fails the wrapper
- **WHEN** an assigned wrapper runs in CI and pytest reports a skipped test outside the deep-tier allow-list, for example an ffmpeg-gated test on a runner without ffmpeg
- **THEN** the wrapper SHALL fail naming the skipped test

### Requirement: Pytest wrappers are required only where CI asks for them
A pytest wrapper SHALL fail when its toolchain is missing only while the CI requirement flag is set. Without the flag, for example under a local `npm test` or the publish gate, it SHALL skip with a reason that names the missing toolchain.

#### Scenario: Local run without uv
- **WHEN** a developer without `uv` runs `npm test`
- **THEN** each pytest wrapper SHALL skip with a reason naming `uv`, and `npm test` SHALL NOT fail because of it

#### Scenario: CI shard without uv
- **WHEN** a pytest wrapper is assigned to a CI shard that sets the requirement flag and `uv` is missing
- **THEN** the wrapper SHALL fail naming `uv`

### Requirement: The aggregate treats the OS-pool jobs as conditional
The CI aggregate check SHALL count a skipped macOS or Windows pool job as success only when the selection left the OS pool empty. It SHALL fail when the selection assigned files to the OS pool and either pool job did not succeed.

#### Scenario: Skipped empty pool is green
- **WHEN** the selection leaves the OS pool empty and both pool jobs are skipped
- **THEN** the aggregate SHALL NOT report either pool job as a problem

#### Scenario: Skipped non-empty pool is red
- **WHEN** the selection assigns files to the OS pool and the macOS pool job is skipped or fails
- **THEN** the aggregate SHALL fail naming the macOS pool job

### Requirement: The aggregate checks rerun records and the stress job
On a pull request, the CI aggregate check SHALL require a readable rerun record from every unit shard that ran tests, which is all of them when the selection could not list tests, and SHALL require the stress job to succeed. On any other event it SHALL expect no record and SHALL accept a skipped stress job.

#### Scenario: Record is missing
- **WHEN** a pull request run has a green unit matrix but one shard that ran tests stored no record
- **THEN** the aggregate SHALL fail naming the shard

#### Scenario: Empty shard
- **WHEN** the selection lists tests, a shard had no assigned files, and it stored no record
- **THEN** the aggregate SHALL NOT report it

#### Scenario: Push to develop
- **WHEN** the stress job is skipped and no records exist on a push to `develop`
- **THEN** the aggregate SHALL NOT report either

#### Scenario: Stress job skipped on a pull request
- **WHEN** the stress job is skipped or cancelled on a pull request
- **THEN** the aggregate SHALL fail naming the stress job

#### Scenario: Selection could not list tests
- **WHEN** `enumerated` is false on a pull request and one of the four shards stored no record
- **THEN** the aggregate SHALL fail naming that shard
