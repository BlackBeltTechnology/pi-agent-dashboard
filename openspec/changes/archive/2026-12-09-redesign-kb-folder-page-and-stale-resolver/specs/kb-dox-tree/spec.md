## ADDED Requirements

### Requirement: Transactional stale-row resolve

`kb dox resolve --decisions <file> [--write] --json` SHALL apply judged decisions `[{agentsFile,row,verdict:"KEEP"|"REWRITE",purpose?}]` to stale rows as one transaction. These decisions SHALL be skipped with a reason and never acked:
- an unknown or non-stale row (`unknown-row`);
- an `agentsFile` that resolves outside `cwd` (`outside-cwd`);
- a REWRITE without `purpose` (`missing-purpose`);
- a `purpose` containing a newline or an unescaped `|`, longer than 300 characters, or holding a markdown link or an HTML tag (`invalid-purpose`).

The same logic SHALL be exported as `resolveDecisions(opts)` from the package entry.

With `--write` it SHALL:
1. Record the lint issues of each affected AGENTS.md.
2. Snapshot each file's bytes and apply the rewrites.
3. Re-lint, and restore the snapshot of any file that gained an issue, marking its rows skipped (`lint-regression`).
4. Then, holding the staleness lock only for this phase, ack only those targets whose every stale row is KEEP, rewritten or unchanged.

A REWRITE equal to the current cell is `unchanged`. Output: `{ rewritten, kept, unchanged, skipped: [{agentsFile,row,reason}], acked }`. Without `--write` it reports what it would do and changes nothing.

#### Scenario: Mixed decisions
- **GIVEN** decisions with one valid REWRITE, one KEEP, one REWRITE without purpose and one REWRITE equal to the current cell, each for a different target
- **WHEN** `kb dox resolve --decisions d.json --write --json` runs
- **THEN** the output lists them under `rewritten`, `kept`, `skipped` (`missing-purpose`) and `unchanged`
- **AND** only the valid REWRITE changes a file, and three targets are acked

#### Scenario: Escape attempt
- **WHEN** a decision names `agentsFile: "../other/AGENTS.md"`
- **THEN** it is skipped with `outside-cwd` and no file outside `cwd` is read or written

#### Scenario: Lint regression restores bytes
- **GIVEN** an AGENTS.md with an uncommitted user edit, and a rewrite that adds a lint issue to it
- **THEN** the file's bytes equal its pre-run bytes, its rows are skipped with `lint-regression`, and none of its targets are acked

#### Scenario: Shared target
- **GIVEN** two stale rows point at the same target and one is skipped
- **THEN** that target is not acked

### Requirement: Staleness writes are serialized

Every writer of `.pi/dashboard/kb/dox-staleness.json` SHALL hold an exclusive lock file `dox-staleness.json.lock` across its whole read-modify-write and SHALL write the file by atomic rename. The writers are:
- `resolveDecisions` and `ackTargets`;
- kb-extension's `acknowledgeRows` (load and save);
- `seed.ts` `copyStaleness`.

The lock records `{ pid, at }`, and the holder refreshes `at` every 2 s. A lock SHALL be broken only when its pid is dead or `at` is older than 30 s. kb-extension SHALL wait at most 2 s for the lock, then log and skip that acknowledgement.

#### Scenario: Concurrent acks
- **WHEN** `kb dox resolve` and kb-extension acknowledge different targets at the same time
- **THEN** both acknowledgements are present in the file afterwards

#### Scenario: Live lock not stolen
- **GIVEN** a live holder that refreshed the lock 3 s ago and has held it for 40 s
- **THEN** another writer waits instead of breaking it

#### Scenario: Dead holder
- **GIVEN** a lock whose pid no longer exists
- **THEN** the next writer breaks it and proceeds

### Requirement: Counts-only triage

`buildWorkItems` SHALL accept `countOnly: true`. In that mode it resolves baselines without building diffs. Every git call SHALL run with a 5 s timeout and `GIT_OPTIONAL_LOCKS=0`.

#### Scenario: Counts without diffs
- **WHEN** `buildWorkItems({ countOnly: true })` runs on a drifted tree
- **THEN** each item has `baselineFound` set and an empty `diff`, and no `git diff` process is started
