# ship-it — `worktree` isolation

Read when `cfg.isolation.mode` is `worktree`. `cli` = the package CLI
(`node "<skill directory>/../../../dist/cli.js"`). Config values come from the
resolved object of step 1 (`cfg.*`); config commands run only through `cli exec`.

## Where ship-it runs

`plan-proposal` committed the change on `cfg.git.baseBranch` and stopped. It
**reports** the creation command and never runs it:

```example sh
git worktree add <cfg.isolation.worktreeDir>/<cfg.isolation.worktreePrefix><change> -b <branch from cfg.git.branchTemplate> <cfg.git.baseBranch>
```

When the dashboard is reachable, its start-work action does the same. The
human (or the dashboard) creates the worktree; `ship-it` starts **inside** it.
Without a dashboard the reported `git worktree add` is the way.

## Enter

`cli isolate enter [--change <change>]` — the change name is the worktree
directory name minus `cfg.isolation.worktreePrefix`, or `--change`. It records
the entry record (mode, branch, `planningRef`, `startRef`) under the git
directory, outside version control. A fresh worktree has no dirty-tree check; a
re-entry with a matching record resumes. `--mode branch` narrows to `branch`
isolation for this run (the only allowed override); then follow `branch.md`.

## Integrate (step 2.5)

`cli isolate integrate --change <change>` — fetch and merge `{baseRef}` into the
worktree branch. Conflict → merge aborted, tree unchanged, STOP (escape hatch).

## Finish (ship-change steps 9/10)

`cli isolate finish --change <change>`, only after the archive+sync gate passed
and the PR is merged:

1. **Harness down first.** When `harness.enabled`, `harness.down` runs **before**
   the worktree is removed — a leaked container makes the worktree busy and
   stalls removal. The step-3 trap already ran it on any abort.
2. Remove the worktree **from the parent checkout**: `git worktree remove <path>`
   (the CLI refuses when the current checkout is not a linked worktree).
3. Delete the change branch when `cfg.forge.deleteBranch` is true.
4. Fast-forward the parent's base branch (`pull --ff-only`); a failure is left to
   the human and reported, never forced. No `reset`, no `clean`.

## Parallelism

Several changes may be in flight, one worktree each. Each has its own harness
state file, so harness ports never collide.
