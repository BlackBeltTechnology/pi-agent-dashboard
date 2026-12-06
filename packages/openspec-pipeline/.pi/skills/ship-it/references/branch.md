# ship-it — `branch` isolation

Read when `cfg.isolation.mode` is `branch` (or when `--mode branch` narrows a
`worktree` config). One checkout, one change in progress at a time.
`cli` = `node "<skill directory>/../../../dist/cli.js"`; settings come from
`cfg.*`, config commands only through `cli exec`.

## Enter

`cli isolate enter [--change <change>]`:

- **Change name**: `--change`, else parsed from the current branch against
  `cfg.git.branchTemplate`. On the base branch, or on a branch that does not
  match the template (or yields an invalid name), it stops naming the missing
  `--change` and the template, and changes nothing.
- **Refuses** on a **detached HEAD** (nothing changed), and — on first entry —
  on a dirty tree (it lists the dirty paths), and when another change branch is
  checked out with uncommitted work.
- **Creates the change branch** from the **local** base branch HEAD (so it
  carries the unpushed planning commit), or does `git switch` to it when it
  exists. It records the entry record: mode, branch, `planningRef` (local base
  HEAD at entry — the planning commit) and `startRef`.
- **Re-entry** on the change branch with a matching entry record allows a dirty
  tree (resume after a hand-back, a `SHIP_IT_BLOCKED.md`, partial work).

## Integrate (step 2.5)

`cli isolate integrate --change <change>` merges `{baseRef}` into the change
branch (conflict → aborted, STOP).

## Finish (ship-change steps 9/10)

`cli isolate finish --change <change>`, after the PR is merged and the
archive+sync gate passed:

1. Harness down first (when `harness.enabled`).
2. Verify the merge through the forge CLI of `cfg.forge.kind` (exact commands are
   in `ship-change`; the other forge CLI is never run). `forge.kind: none` cannot
   verify: keep the branch, run no `-D`, no base repair, report "unverified".
3. `git switch <base>` and fetch; `pull --ff-only`.
4. A squash-merged branch is deleted with `git branch -D` **only** after the PR
   is verified MERGED **and** the local branch tip equals the PR head commit;
   otherwise the branch is kept and both commits are reported.
5. **Base repair.** The local base carries the unpushed planning commit
   (`planningRef`), which a squash does not make an ancestor of `{baseRef}`, so
   `--ff-only` can fail — and the **next** change's branch would then carry the
   already-archived change. When the archived change directory exists at the
   fetched `{baseRef}` and the local base tip equals `planningRef`, run
   `git rebase --onto <baseRef> <planningRef> <base>`: it drops exactly the
   planning commit and prints `planningRef` (recover via the reflog). No `reset`,
   no `clean`. When the base tip differs from `planningRef`, or the rebase stops,
   `git rebase --abort` if needed, report the divergence naming `planningRef`,
   leave the base branch untouched, and still count the run as shipped.
