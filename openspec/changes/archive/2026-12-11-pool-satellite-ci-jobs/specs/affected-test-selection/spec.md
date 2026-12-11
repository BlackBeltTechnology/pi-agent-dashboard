# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Every shard proves it ran what it was assigned
Each unit shard, the real-process job, the packaging-scenarios job, the macOS and Windows pool jobs, and the nightly budget job SHALL compare the test files its vitest run actually executed against the files the selector assigned to it. It SHALL fail when any assigned file did not execute. The budget job SHALL also fail when an assigned file reports no executed case or any skipped case, so that an environment gate cannot turn a budget file into a silent pass. Every job SHALL apply that same strict rule to any assigned file on the checked-in environment-gated list (the pytest wrappers and the Blender real-runtime suites). A shard with no assigned files SHALL skip vitest and succeed. The budget job SHALL instead run vitest also when no file is assigned to it, so that it always uploads a report and an empty lane is green.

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
