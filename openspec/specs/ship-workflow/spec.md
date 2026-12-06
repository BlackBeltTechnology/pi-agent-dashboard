# ship-workflow Specification

## Purpose
The ship workflow integrates `origin/develop` into the change worktree before the strongest validation gate that will run, so the gate validates the tree the PR ships.

## Requirements

### Requirement: develop integration precedes the strongest ship gate

The ship workflow SHALL integrate `origin/develop` into the change's worktree
branch **before** the strongest validation gate that will run, so that gate
validates the tree that the PR ships.

- The integration SHALL be a merge of the remote ref `origin/develop`
  (`git merge --no-edit origin/develop`), NOT a rebase, and SHALL never require a
  force-push.
- Under `ship-it`, the merge SHALL occur before the docker e2e harness step, so
  the harness validates the merged tree.
- Under standalone `ship-change`, the merge SHALL occur before the vitest+build
  verify gate.
- The merge SHALL be idempotent: when the branch is already up to date it
  produces no merge commit.
- On an unresolved merge conflict the workflow SHALL abort the merge and STOP
  (report), and SHALL NOT proceed to any gate or open a PR.

#### Scenario: worktree behind develop, shipped via ship-it

- **GIVEN** a worktree branch based on a `develop` that has since advanced
- **WHEN** `ship-it` runs
- **THEN** `origin/develop` is merged before the harness step
- **AND** the harness validates the merged tree
- **AND** the PR opens with `mergeStateStatus=MERGEABLE`, not `DIRTY`

#### Scenario: standalone ship-change integrates before the verify gate

- **GIVEN** `ship-change` invoked directly (no harness) on a stale branch
- **WHEN** the workflow reaches the verify gate
- **THEN** `origin/develop` has already been merged
- **AND** `npm test` + build run against the merged tree

#### Scenario: up-to-date branch is a no-op

- **GIVEN** a worktree branch already current with `origin/develop`
- **WHEN** the integration step runs
- **THEN** no merge commit is created and the workflow proceeds unchanged

#### Scenario: conflict aborts before any gate

- **GIVEN** merging `origin/develop` produces an unresolved conflict
- **WHEN** the resolution recipes do not fully apply
- **THEN** the merge is aborted, the workflow STOPs and reports
- **AND** no PR is opened

### Requirement: ship-change opens a PR with a structured body

`ship-change` SHALL write the pull-request body to a file and pass it with
`gh pr create --body-file`. The file SHALL be written by a quoted heredoc or a file-write tool (never `printf` or an unquoted heredoc) and overwritten, not appended, on each run.
The body SHALL contain, in order: `## Summary` (the
smallest view of the change, such as a Mermaid diagram or diff sketch derived from
`design.md`), `## Evidence` (the ids of `automated` test-plan scenarios whose test task is checked in the archived `tasks.md`, or a screenshot for a
visual change; `n/a — <reason>` when none), `## Merge Danger` (whether the change is a one-way or two-way door,
and its blast radius), and a footer naming the OpenSpec change and any deferred
manual QA. A section with no source SHALL read `n/a — <reason>` instead of being
omitted. Because the change is archived before the PR is opened, `design.md` and
`test-plan.md` SHALL be read from `openspec/changes/archive/<date>-<change>/`.

#### Scenario: PR body has every section

- **WHEN** `ship-change` opens a PR for a change
- **THEN** the body contains `## Summary`, `## Evidence` and `## Merge Danger` in that order
- **AND** it ends with a footer naming the change and the deferred-QA line

#### Scenario: Section without a source

- **WHEN** the change has no `design.md` diagram source or no test-plan evidence
- **THEN** that section reads `n/a — <reason>` and is still present

#### Scenario: Backticks in the body survive

- **WHEN** the body contains inline code in backticks
- **THEN** it reaches GitHub verbatim because it is passed by file, not by shell substitution
