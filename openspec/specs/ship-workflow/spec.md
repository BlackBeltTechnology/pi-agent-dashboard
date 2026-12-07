# ship-workflow Specification

## Purpose
The ship workflow integrates `origin/develop` into the change worktree before the strongest validation gate that will run, so the gate validates the tree the PR ships.

## Requirements

### Requirement: Base integration precedes the strongest ship gate

The ship workflow SHALL integrate the configured base ref (`git.baseRef`) into the change's branch **before** the strongest validation gate that will run, so that gate
validates the tree that the PR ships. In `in-place` mode (`git.integrate` is `none`) the integration step SHALL be skipped and no PR SHALL be opened.

- The integration SHALL be a merge of the remote ref `{baseRef}`
  (`git merge --no-edit {baseRef}`, where `{baseRef}` is `<git.remote>/<git.baseBranch>` unless `git.baseRef` overrides it), NOT a rebase, and SHALL never require a
  force-push.
- Under `ship-it`, the merge SHALL occur before the test-gate step (the harness when `harness.enabled`), so the gate validates the merged tree.
- Under standalone `ship-change`, the merge SHALL occur before the configured verify gate (`verify.test`, `verify.build`).
- The merge SHALL be idempotent: when the branch is already up to date it
  produces no merge commit.
- On an unresolved merge conflict the workflow SHALL abort the merge and STOP
  (report), and SHALL NOT proceed to any gate or open a PR.

#### Scenario: worktree behind develop, shipped via ship-it

- **GIVEN** a change branch based on a base branch that has since advanced
- **WHEN** `ship-it` runs
- **THEN** `{baseRef}` is merged before the test-gate step
- **AND** the test gate validates the merged tree
- **AND** the PR opens with `mergeStateStatus=MERGEABLE`, not `DIRTY`

#### Scenario: standalone ship-change integrates before the verify gate

- **GIVEN** `ship-change` invoked directly (no harness) on a stale branch
- **WHEN** the workflow reaches the verify gate
- **THEN** `{baseRef}` has already been merged
- **AND** the `verify.test` and `verify.build` commands run against the merged tree

#### Scenario: up-to-date branch is a no-op

- **GIVEN** a change branch already current with `{baseRef}`
- **WHEN** the integration step runs
- **THEN** no merge commit is created and the workflow proceeds unchanged

#### Scenario: conflict aborts before any gate

- **GIVEN** merging `{baseRef}` produces an unresolved conflict
- **WHEN** the resolution recipes do not fully apply
- **THEN** the merge is aborted, the workflow STOPs and reports
- **AND** no PR is opened

#### Scenario: in-place mode has no integration

- **GIVEN** `isolation.mode` is `in-place`
- **WHEN** the ship workflow runs
- **THEN** no merge of the base ref is attempted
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

### Requirement: Forge steps follow the forge setting

When the mode is `worktree` or `branch`, `ship-change` SHALL push the change branch, open the PR against `git.baseBranch`, wait for CI and merge with `forge.mergeStrategy` using only the CLI of `forge.kind` (`gh` for `github`, `glab` for `gitlab`). It SHALL execute no forge command in `in-place` mode.

#### Scenario: GitLab project
- **GIVEN** `forge.kind` is `gitlab` and the mode is `branch`
- **WHEN** `ship-change` opens the PR
- **THEN** it runs `glab` and never `gh`

### Requirement: Remote review runs only when configured

`ship-change` SHALL run its post-push remote review step (waiting for and resolving review-bot threads) only when `review.remote.engine` is `coderabbit` and `review.remote.enabled` is true, matching bot authors from `review.remote.botLogins`. With engine `none` it SHALL skip the step and SHALL NOT wait for any review bot.

#### Scenario: Engine none skips the wait
- **GIVEN** `review.remote.engine` is `none` and CI is green
- **WHEN** `ship-change` reaches the remote review step
- **THEN** it performs no review-thread query and proceeds to merge

#### Scenario: CodeRabbit configured
- **GIVEN** `review.remote.engine` is `coderabbit`
- **WHEN** `ship-change` reaches the remote review step
- **THEN** it waits for and resolves threads authored by the logins in `review.remote.botLogins`
