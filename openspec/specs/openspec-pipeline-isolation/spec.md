# openspec-pipeline-isolation Specification

## Purpose
TBD - created by archiving change add-portable-openspec-pipeline. Update Purpose after archive.

## Requirements

### Requirement: Worktree mode keeps today's flow

In `worktree` mode the planning commit SHALL land on the base branch, ship-it SHALL
run in `<worktreeDir>/<worktreePrefix><change>` on the branch from
`branchTemplate`, and ship-change SHALL remove the worktree from the parent
checkout after merge, after harness teardown.

#### Scenario: Worktree removed after merge
- **WHEN** ship-change merges a change in worktree mode
- **THEN** the harness is torn down, then the worktree is removed from the parent checkout, and the branch is deleted when `forge.deleteBranch` is true

### Requirement: Branch mode works in a single checkout

In `branch` mode ship-it SHALL require a clean working tree on first entry, SHALL
create or switch to the change branch in the same checkout, creating it from the
local base branch HEAD (so it carries the local planning commit), and SHALL refuse
on a detached HEAD. On re-entry on the change branch (an entry record exists for
the change) a dirty tree SHALL be allowed. ship-change SHALL integrate `baseRef`,
push, open the PR, merge per the forge settings, then switch back to the base
branch and delete the change branch. A squash-merged branch SHALL be deleted with
`git branch -D` only after the PR is verified MERGED and the local branch tip
equals the PR head commit; otherwise the branch SHALL be kept and reported. After
that verification `finish` SHALL remove the planning commit from the local base
branch (non-destructively, only when the base tip equals `planningRef`) so the
next change's branch does not carry an already-archived change. Only
one change MAY be in progress per checkout.

#### Scenario: Dirty tree refused
- **GIVEN** uncommitted changes in the checkout and no entry record for the change
- **WHEN** ship-it starts in branch mode
- **THEN** it stops before any git command that changes HEAD and lists the dirty paths

#### Scenario: Branch carries the planning commit
- **GIVEN** plan-proposal committed the change's artifacts on the local base branch without pushing
- **WHEN** ship-it enters the change in branch mode
- **THEN** the new branch contains `openspec/changes/<change>/` including `proposal.md`, `design.md`, `specs/**`, `tasks.md` and `test-plan.md`

#### Scenario: Resume on the change branch with a dirty tree
- **GIVEN** an entry record for the change, the checkout on the change branch, and uncommitted work or a `SHIP_IT_BLOCKED.md`
- **WHEN** ship-it starts again
- **THEN** it does not refuse for the dirty tree and continues under the idempotent-entry rules

#### Scenario: Back on base after merge
- **WHEN** ship-change completes a squash merge in branch mode and the PR is MERGED with the local tip equal to the PR head
- **THEN** the checkout is on the base branch and the change branch no longer exists locally
- **AND** when the local base cannot fast-forward to `baseRef` because it carries the unpushed planning commit, the local base tip equals the recorded `planningRef` and the archived change directory exists at the fetched `baseRef`, ship-change moves the base branch to `baseRef` with `git rebase --onto <baseRef> <planningRef> <base>`, prints `planningRef` and runs no `reset`
- **AND** when the base tip differs from `planningRef` or the rebase stops, ship-change aborts any rebase in progress, reports the divergence naming `planningRef`, leaves the base branch unchanged and still counts the run as shipped

#### Scenario: Second change after a squash-merged first one
- **GIVEN** change A shipped in branch mode by a squash merge and `finish` repaired the local base
- **WHEN** ship-it enters change B in branch mode
- **THEN** B's branch does not contain `openspec/changes/A/` and B's diff against `baseRef` contains no path under `openspec/changes/A/`

#### Scenario: Merge state is verified through the forge CLI of forge.kind
- **GIVEN** branch mode and a merged squash PR
- **WHEN** `finish` verifies the merge
- **THEN** for `forge.kind: github` it reads `gh pr view <branch> --json state,headRefOid` (`MERGED`), for `gitlab` it reads `glab mr view <branch> --output json` (`state: "merged"`, `sha`), and the other forge CLI is never run
- **AND** for `forge.kind: none` in `branch` or `worktree` mode `finish` cannot verify: it keeps the branch, runs no `-D` and no base repair, and reports "unverified"

#### Scenario: Unverified branch is kept
- **GIVEN** the local change branch tip differs from the merged PR's head commit
- **WHEN** ship-change reaches branch deletion
- **THEN** the branch is not deleted and the report names both commits

#### Scenario: Detached HEAD refused
- **GIVEN** a detached HEAD
- **WHEN** ship-it starts in `branch` or `in-place` mode
- **THEN** it stops naming the detached HEAD and changes nothing

### Requirement: In-place mode has no branch and no PR

In `in-place` mode ship-it SHALL implement on the current branch (refusing a
detached HEAD) with a clean tree at first entry, SHALL record the HEAD at first
entry as the diff base, and SHALL leave its per-round review commits on the current
branch. ship-change SHALL skip integration, push, PR, CI and remote review, run
the configured verify commands and gates, archive the change and make exactly one
commit (the archive commit) on the current branch, and push only when
`git.pushInPlace` is true.

#### Scenario: No forge calls
- **WHEN** ship-change runs in in-place mode
- **THEN** no `gh` or `glab` command is executed and exactly one new commit made by ship-change, containing the archived change, exists on the current branch

#### Scenario: Review diff in a remote-less checkout
- **GIVEN** in-place mode, no remote and an entry record with `startRef`
- **WHEN** the local review gate builds its diff
- **THEN** the diff range is `startRef...HEAD` and the gate does not fail on an unresolvable `baseRef`

### Requirement: plan-proposal stops at the isolation boundary

plan-proposal SHALL commit the planning artifacts and stop with a mode-specific
next step: worktree mode reports the worktree creation command (plan-proposal never
creates the worktree); branch mode names running ship-it in the same checkout;
in-place mode offers to continue with ship-it.

#### Scenario: In-place continue offer
- **WHEN** plan-proposal finishes in in-place mode with `ask_user` available
- **THEN** it asks whether to continue with ship-it now and does nothing further without a yes
