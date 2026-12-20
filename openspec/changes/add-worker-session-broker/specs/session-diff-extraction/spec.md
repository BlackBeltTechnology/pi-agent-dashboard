## MODIFIED Requirements

### Requirement: Optional git diff enrichment

When the session cwd is a git repository, the server SHALL optionally include aggregate `git diff HEAD` output per file AND optional per-file and aggregate line-change counts derived from `git diff --numstat HEAD`. Git-diff enrichment for the session-diff request path SHALL be computed **without blocking the Node event loop**: no synchronous git subprocess (`spawnSync`) SHALL run on the `GET /api/session-diff` request path. Per-file content diffs SHALL be produced from a **single** batched `git diff` invocation over the worktree (not one subprocess per changed file), split per file. A tracked file whose diff or on-disk blob exceeds `TRACKED_DIFF_MAX_BYTES` SHALL be listed with its numstat `additions`/`deletions` but no text `gitDiff`. When the batched `git diff` output exceeds the batched-diff output limit, tracked files SHALL be listed with numstat counts but no text `gitDiff` (see "Tracked-file diff size cap"). For a session bound to a worker task, the same git commands SHALL run inside that task's container through the worker broker, with the same caps and response shape.

#### Scenario: Git repo with uncommitted changes
- **WHEN** the session cwd is a git repository
- **AND** a file has uncommitted changes vs HEAD
- **AND** the whole-worktree batched diff output is within the batched-diff output limit
- **THEN** the file entry SHALL include `gitDiff` with the unified diff output for that file
- **AND** the file entry SHALL include `additions` and `deletions` (non-negative integers) from `git diff --numstat HEAD`
- **AND** the response SHALL include `totalAdditions` and `totalDeletions` summing all files
- **AND** `isGitRepo` SHALL be `true`

#### Scenario: Content diffs come from one batched spawn
- **WHEN** the session has N (N > 1) changed tracked files
- **THEN** the server SHALL compute all per-file content diffs from a single `git diff` subprocess over the worktree
- **AND** it SHALL NOT spawn one `git diff -- <path>` subprocess per changed file

#### Scenario: No synchronous git spawn on the request path
- **WHEN** `GET /api/session-diff` computes enrichment for a git repo
- **THEN** every git subprocess it runs SHALL be asynchronous (non-blocking)
- **AND** no `spawnSync` git call SHALL be reachable from the session-diff request handler

#### Scenario: Non-git repository
- **WHEN** the session cwd is not a git repository
- **THEN** `isGitRepo` SHALL be `false`
- **AND** no `gitDiff` fields SHALL be present
- **AND** `additions`, `deletions`, `totalAdditions`, `totalDeletions` SHALL be absent

#### Scenario: Git not available or errors
- **WHEN** git commands fail (e.g., corrupted repo, git not installed)
- **THEN** the endpoint SHALL still return the event-based changes with `isGitRepo: false`
- **AND** SHALL NOT fail the request
- **AND** SHALL omit the numstat-derived count fields

#### Scenario: Binary or unmergeable file in numstat
- **WHEN** `git diff --numstat` reports `-` for additions/deletions (binary file)
- **THEN** the file entry SHALL omit `additions`/`deletions` rather than emit a non-numeric value
- **AND** that file SHALL NOT contribute to `totalAdditions`/`totalDeletions`
- **AND** that file SHALL omit `gitDiff`

#### Scenario: Worker session enrichment comes from the task container
- **WHEN** `GET /api/session-diff` is served for a session bound to a running worker task
- **THEN** `gitDiff`, `additions` and `deletions` SHALL come from git executed in that task's container
- **AND** no git subprocess SHALL run on the dashboard host for that session

#### Scenario: Worker unavailable degrades to event-based changes
- **WHEN** the worker of a worker-backed session is offline or its container is not running
- **THEN** the endpoint SHALL return the event-based changes with `isGitRepo: false` and a `code` naming the cause
