## MODIFIED Requirements

### Requirement: Teammates do not edit tasks.md or spec deltas

For members of an `openspec-apply` team the bridge guard SHALL block `write` and `edit` calls whose realpath (symlinks and `..` resolved), under pi 1.11.0's or an older pi's reading of the path (a leading `@`, Unicode spaces and pi's other candidate spellings), lies at `<lead cwd>/openspec/changes/*/tasks.md` or under `<lead cwd>/openspec/changes/*/specs/`. The lead is not guarded. The briefing SHALL state that `bash` is not covered.

#### Scenario: Edit refused
- **WHEN** a teammate calls `edit` on `openspec/changes/x/tasks.md`
- **THEN** the call is blocked with a reason naming the sole-writer rule

#### Scenario: Traversal and symlink
- **WHEN** a teammate edits `packages/../openspec/changes/x/tasks.md` or a symlink to it
- **THEN** the call is blocked

#### Scenario: Source files are free
- **WHEN** a teammate edits `packages/foo/src/a.ts`
- **THEN** the guard does not interfere

#### Scenario: A leading @ does not bypass the guard
- **GIVEN** `<lead cwd>/@t` is a symlink to `<lead cwd>/openspec/changes/x/tasks.md`
- **WHEN** a teammate calls `edit` on `@t`, or on `@openspec/changes/x/tasks.md`
- **THEN** both calls are blocked
