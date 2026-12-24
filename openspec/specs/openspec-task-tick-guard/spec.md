# openspec-task-tick-guard Specification

## Purpose
Keeps the task list of an OpenSpec change a live progress view by holding agents to one ticked task per tool call, separate from commits, no matter how long the session is.

## Requirements

### Requirement: The guard is active only in pipeline projects

The guard SHALL act on a `tasks.md` only when the checkout that holds it has a valid
`.pi/openspec-pipeline.json` in which `tasks.tickGuard` is not `off`. `tasks.tickGuard`
SHALL accept `block`, `warn` and `off` and default to `block`.

#### Scenario: Project without a pipeline config
- **WHEN** an agent ticks three tasks in one edit in a project without `.pi/openspec-pipeline.json`
- **THEN** the call runs and its result is unchanged

#### Scenario: Task list of another project
- **GIVEN** a session in a pipeline project
- **WHEN** an agent ticks three tasks in one edit of a `tasks.md` whose own project has no pipeline config
- **THEN** the call runs and its result is unchanged

#### Scenario: Default mode
- **GIVEN** a pipeline config without a `tasks` key
- **WHEN** an agent ticks two tasks in one edit
- **THEN** the call is rejected

#### Scenario: Warn mode
- **GIVEN** `tasks.tickGuard` is `warn`
- **WHEN** an agent ticks two tasks in one edit
- **THEN** the call runs and its result carries a notice naming both tasks

#### Scenario: Off
- **GIVEN** `tasks.tickGuard` is `off`
- **WHEN** an agent ticks two tasks in one edit
- **THEN** the call runs and its result is unchanged

### Requirement: File edits tick at most one task

An `edit` or `write` call on the `tasks.md` of an active change SHALL be rejected when
applying it would turn more than one existing open task into a done task. The reason
SHALL name the tasks and tell the agent to tick each one in its own call once it is
verified. This SHALL also hold for a change in another checkout of the project.

#### Scenario: Two ticks in one edit
- **WHEN** an `edit` call changes tasks 1.1 and 1.2 from open to done
- **THEN** the call is rejected, the reason names 1.1 and 1.2, and the file is unchanged

#### Scenario: Task list in a worktree
- **WHEN** a session in the main checkout edits `.worktrees/os-x/openspec/changes/x/tasks.md` by relative path and ticks two tasks
- **THEN** the call is rejected

#### Scenario: Separate calls in one message
- **WHEN** an agent sends two `edit` calls in one message that tick one task each
- **THEN** both run

#### Scenario: Edit that does not apply
- **WHEN** an `edit` call names text that is not in the file
- **THEN** the guard does not reject it and the tool reports its own error

### Requirement: Only real ticks are counted

A tick SHALL be an existing open task that becomes done. New, removed and unticked
tasks SHALL NOT count. Renumbering or reordering tasks, or appending a note to one,
SHALL NOT hide or create a tick.

#### Scenario: One tick with a reworded task
- **WHEN** an `edit` call ticks task 1.1 and changes the text of open task 1.2
- **THEN** the call runs

#### Scenario: Ticks with added notes
- **WHEN** an `edit` call ticks 1.1 and 1.2 and appends "(verified)" to both lines
- **THEN** the call is rejected and the reason names 1.1 and 1.2

#### Scenario: New task list
- **WHEN** a `write` call creates a `tasks.md` that contains done tasks
- **THEN** the call runs

#### Scenario: Deleting repeated tasks
- **GIVEN** four tasks without ids and with the same text, two open followed by two done
- **WHEN** an `edit` call deletes the two open ones
- **THEN** the call runs

#### Scenario: Renumbering done tasks
- **GIVEN** open tasks 1.1 and 1.2 and done tasks 1.3 and 1.4 with different texts
- **WHEN** an `edit` call removes the open ones and renumbers the done ones to 1.1 and 1.2
- **THEN** the call runs

#### Scenario: Unticking several tasks
- **WHEN** an `edit` call changes three tasks from done to open
- **THEN** the call runs

### Requirement: Shell commands that visibly tick in bulk are rejected

A shell command SHALL be rejected before it runs when its in-place `sed` or `perl`
substitutions mark two or more distinct literal task ids done in the `tasks.md` of an
active change, or when one of them marks every open task done and there is more than
one. The same SHALL hold for shell code passed to `ctx_execute` and for the commands of
`ctx_batch`. Other files, comments, heredoc text and quoted text that is only data
SHALL NOT count.

#### Scenario: Loop over ids
- **WHEN** a command runs `for i in 2.4 2.5 2.6; do sed -i '' "s/^- \[ \] $i /- [x] $i /" $T; done` with `T` set to a change's `tasks.md`
- **THEN** it is rejected and no task is ticked

#### Scenario: Chained substitutions
- **WHEN** a command ticks 2.2 and 2.3 with two `sed -i` calls
- **THEN** it is rejected

#### Scenario: Replace every box
- **GIVEN** a `tasks.md` with five open tasks
- **WHEN** a command runs `sed -i '' 's/- \[ \]/- [x]/'` on it
- **THEN** it is rejected

#### Scenario: Same relative path in another directory
- **GIVEN** the session's project has an active change `x`
- **WHEN** a command changes to a directory without a pipeline config and ticks every box of `openspec/changes/x/tasks.md` there
- **THEN** it runs

#### Scenario: Same task twice
- **WHEN** a command ticks 2.3 with a BSD `sed -i ''` form and falls back to the GNU form for the same task after `||`
- **THEN** it runs

#### Scenario: Checklist in another file
- **WHEN** a command writes `[x]` twice into `README.md` with `sed -i`
- **THEN** it runs and its result is unchanged

#### Scenario: Bulk tick through context-mode
- **WHEN** `ctx_execute` with language `shell` runs a loop that ticks 2.4 and 2.5
- **THEN** it is rejected

#### Scenario: Ticks spread over a batch
- **WHEN** one `ctx_batch` call ticks 2.4 in one command and 2.5 in another
- **THEN** it is rejected

#### Scenario: Loop over a single id
- **WHEN** a command runs the same loop over `2.3` only
- **THEN** it runs

#### Scenario: Planning edit
- **WHEN** a command uses `sed -i` to change a date in `tasks.md`
- **THEN** it runs and its result is unchanged

#### Scenario: Example inside a heredoc
- **WHEN** a command writes a document through a heredoc whose text contains a bulk-tick loop
- **THEN** it runs

### Requirement: A tick and a commit are separate calls

A shell command that visibly marks a task done and also runs `git commit` SHALL be
rejected, even for one task. Committing an already ticked `tasks.md` SHALL be allowed.

#### Scenario: Tick inside a commit command
- **WHEN** a command ticks 3.8 with `sed -i` and then runs `git commit`
- **THEN** it is rejected and nothing is committed

#### Scenario: Commit in another directory
- **WHEN** a command ticks one task with `sed -i` and runs `git -C .worktrees/os-x commit -m done`
- **THEN** it is rejected

#### Scenario: Task text that mentions a commit
- **WHEN** a command ticks one task whose text contains "git commit" and runs no git command
- **THEN** it runs

#### Scenario: Commit message that mentions a tick
- **WHEN** a command runs `git commit -m "explain sed -i and [x]"` and ticks nothing
- **THEN** it runs

#### Scenario: Commit after a separate tick
- **GIVEN** task 3.8 was ticked in an earlier call
- **WHEN** a command runs `git add openspec && git commit`
- **THEN** it runs and its result is unchanged

### Requirement: Bulk ticks that could not be foreseen are reported

When an allowed `edit`, `write`, shell or `ctx_execute` call names a watched `tasks.md`
and more than one task became done during it, or one task became done and the call also
ran `git commit`, the guard SHALL add a notice naming the tasks to the result. It SHALL
keep the original output, including structured content, and SHALL NOT change `tasks.md`.

#### Scenario: Python script ticks four tasks
- **WHEN** a command runs a Python script that names `tasks.md` and ticks four tasks
- **THEN** the original output is kept, a notice names the four tasks, and the file stays as the script left it

#### Scenario: Reporting survives an aborted call
- **GIVEN** a watched call that was aborted before it ran
- **WHEN** a later call ticks three tasks through a script
- **THEN** its result carries a notice naming the three tasks

### Requirement: Ticks that are not the agent's own are not reported

The guard SHALL add no notice for git operations that bring in other content, for
`manifest defer --write` unless the same call also runs `git commit`, for calls that
only read or delegate work, and for calls that overlapped another watched call on the
same file. A blocked or aborted call SHALL NOT count as overlapping later calls.

#### Scenario: Merge brings in ticks
- **WHEN** a command names `tasks.md` and runs `git merge`, which brings in five done tasks
- **THEN** the result is unchanged

#### Scenario: Subagent ticks its own tasks
- **WHEN** an `Agent` call whose prompt names `tasks.md` returns after its subagent ticked four tasks one by one
- **THEN** the result is unchanged

#### Scenario: Deferral combined with a commit
- **WHEN** one command runs `manifest defer --write`, which closes a task, and then `git commit`
- **THEN** its result carries a notice

### Requirement: The guard never breaks a session

An internal error, an unreadable file or an invalid config SHALL let the call through
with its result unchanged.

#### Scenario: Unreadable task list
- **WHEN** `tasks.md` cannot be read while an edit is checked
- **THEN** the call runs

#### Scenario: Invalid config
- **WHEN** `.pi/openspec-pipeline.json` is not valid JSON
- **THEN** every call runs

### Requirement: Deferred tasks are closed by a verified command

`openspec-pipeline manifest defer --write` SHALL tick the leftover open tasks only when
every one of them is deferrable by the existing deferral rule. Otherwise it SHALL write
nothing and return the exit code it returns without `--write`. `ship-change`, also when
`ship-it` runs it inline, SHALL close deferred tasks with this command.

#### Scenario: All leftovers deferrable
- **GIVEN** three open tasks that are all deferrable
- **WHEN** `manifest defer --write` runs
- **THEN** it exits 0, the three tasks are done, no other line changed, and the guard neither rejects nor reports it

#### Scenario: One leftover is real work
- **GIVEN** three open tasks of which one is not deferrable
- **WHEN** `manifest defer --write` runs
- **THEN** `tasks.md` is unchanged and the exit code is the one returned without `--write`

### Requirement: Deferral honours the configured keywords

For a change without `test-plan.md`, `manifest defer` SHALL use `defer.legacyKeywords`
from the config of the checkout that holds the task list, or the built-in list when
there is no config file. An invalid config SHALL exit 2 and write nothing.

#### Scenario: Custom keywords
- **GIVEN** no `test-plan.md`, `defer.legacyKeywords` set to `["field trial"]`, and one open task "Run the field trial"
- **WHEN** `manifest defer --write` runs
- **THEN** it exits 0 and the task is done

#### Scenario: Invalid config
- **GIVEN** a config that is not valid JSON
- **WHEN** `manifest defer --write` runs
- **THEN** it exits 2 and `tasks.md` is unchanged
