# Spec Delta

## MODIFIED Requirements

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
