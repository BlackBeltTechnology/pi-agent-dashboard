# Spec Delta

## MODIFIED Requirements

### Requirement: Session card surfaces uncommitted working-tree state

The selected row of a worktree session and the folder branch line SHALL display the count of uncommitted files (staged + unstaged + untracked) and the branch's ahead/behind drift versus its upstream, sourced from `DashboardSession.gitStatus`. The indicator SHALL be hidden when the working tree is clean AND the branch is in sync.

The indicator SHALL be the action at the end of the branch line, in the action colour of detail lines, and SHALL NOT shrink. It SHALL read "Commit N" when files are uncommitted, followed by the ahead and behind counts. Its text SHALL reach at least 4.5:1 contrast against its background in every built-in theme. The row and the folder SHALL use the same component.

#### Scenario: Dirty working tree shows a count pill

- WHEN a session's cwd has 5 uncommitted files
- THEN the branch line shows "Commit 5" and its tooltip names 5 uncommitted files
- AND activating it opens the commit dialog

#### Scenario: Ahead/behind drift is shown when non-zero

- WHEN the branch is 2 commits ahead and 1 behind upstream
- THEN the branch line shows `↑2` and `↓1`
- AND when ahead and behind are both 0 no drift counts render

#### Scenario: Clean and in-sync hides the indicator

- WHEN the working tree is clean AND ahead = 0 AND behind = 0
- THEN no commit action and no drift counts are rendered

#### Scenario: Legacy or inconclusive probe renders nothing

- WHEN `gitStatus` is absent on the session
- THEN the indicator renders nothing and no error is shown

#### Scenario: Pill meets AA contrast in both base themes

- WHEN the commit action renders on a selected row and on a folder, in the base light theme and in the base dark theme
- THEN the computed contrast of its text and of the ahead and behind counts against the composited background is at least 4.5:1 in every case

### Requirement: Indicator attaches to the shell's existing git surface

The indicator SHALL render on the same surface the shell already uses for git — the folder branch line for the folder's own checkout, however many sessions it has, and the branch line of the selected row for a worktree session. It SHALL NOT be duplicated on the rows of sessions that share the folder's checkout.

#### Scenario: Grouped same-cwd sessions show one folder-header indicator

- WHEN two or more non-worktree sessions share the same cwd
- THEN the dirty/drift indicator renders once in the folder header
- AND no dirty/drift indicator renders on the individual session cards

#### Scenario: Solo and worktree sessions show a per-card indicator

- WHEN a folder has exactly one session on its own checkout
- THEN the indicator renders on the folder branch line
- AND WHEN a worktree session is selected
- THEN the indicator renders on that session's branch line

#### Scenario: Folder count sourced without per-session redundancy

- WHEN N sessions share one cwd
- THEN the folder-header count is read from the folder-head poll (one read per cwd)
- AND the feature does not require each of the N sessions to carry a redundant status
