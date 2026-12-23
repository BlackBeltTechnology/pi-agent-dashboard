# packages/tix-api/src/api/__tests__

Names carry test-plan ids (`E12`, `X3`, `S4`, `A7`). Real temporary repos, fake clock.

| File | Purpose |
|------|---------|
| `attach-lfs.test.ts` | attach / fetch; real git-lfs, loopback server. See change: add-ticket-api. |
| `board.budget.test.ts` | `board` in fresh process on 6,322 tickets < 2 s; one key < 100 ms (nightly). See change: add-ticket-api-board-reads. |
| `board.test.ts` | Records = `list` + counts, config, unusable config, unreadable, by keys. See change: add-ticket-api-board-reads. |
| `boundary.test.ts` | No env, cwd, output, network, stray `child_process` in `src/api`. See change: add-ticket-api. |
| `concurrency.test.ts` | Callers in one process; cancelling. See change: add-ticket-api. |
| `create-identity.test.ts` | `new`, key allocation, two worktrees. See change: add-ticket-api. |
| `edit.test.ts` | Static, repo-defined and former keys. See change: add-ticket-api. |
| `errors.test.ts` | One call per code; type test of every operation. See change: add-ticket-api. |
| `exec.test.ts` | argv, removed variables, win32 kill. See change: add-ticket-api. |
| `fix.test.ts` | `--fix`, `--rename-key`. See change: add-ticket-api. |
| `fixtures/list-one-by-one.jsonl` | `list` result of former one-by-one reader. Reference, never regenerate. See change: add-ticket-api-board-reads. |
| `generator.test.ts` | JNG tree valid + sizes. See change: add-ticket-api. |
| `hostile-input.test.ts` | Refused values start no process. See change: add-ticket-api. |
| `index.test.ts` | Index freshness, damage, busy database. See change: add-ticket-api. |
| `init-setup.test.ts` | `initTickets`, root files, LFS URL. See change: add-ticket-api. |
| `links.test.ts` | Relations, changes, parents. See change: add-ticket-api. |
| `list-parallel.test.ts` | Parallel reader: same result, limit, first error, cancelling. See change: add-ticket-api-board-reads. |
| `list-show.test.ts` | Reads, filters, damaged tickets. See change: add-ticket-api. |
| `lock.test.ts` | Waiting, stale locks, heartbeat, hung git. See change: add-ticket-api. |
| `move-workflow.test.ts` | move, claim, release, next, resolutions. See change: add-ticket-api. |
| `new.test.ts` | Creation into a done state. See change: add-ticket-api. |
| `note-themes.test.ts` | Comments, themes, fences. See change: add-ticket-api. |
| `open.test.ts` | Roots, modes, identity table. See change: add-ticket-api. |
| `operations.budget.test.ts` | list / show / validate on 6,324 tickets (nightly). See change: add-ticket-api. |
| `preview.test.ts` | Cuts, fences, comments, symlink, damage. See change: add-ticket-api-board-reads. |
| `reads.test.ts` | No writes, no symlinks (also one that appears between two reads), lazy `node:sqlite`. See change: add-ticket-api, add-ticket-api-board-reads. |
| `renumbering.test.ts` | Key collisions, re-runs, follow-ups. See change: add-ticket-api. |
| `require-git-lfs.test.ts` | The LFS gate itself. See change: add-ticket-api. |
| `resolve.test.ts` | Union, flows, conflicts, follow-ups, remedies, renames. See change: add-ticket-api. |
| `retirement.test.ts` | Cleanup of retired states and relations. See change: add-ticket-api. |
| `search-quality.test.ts` | Hit rates on 300 real tickets. See change: add-ticket-api. |
| `search.budget.test.ts` | Search times + cancelling (nightly). See change: add-ticket-api. |
| `search.test.ts` | Ranking, filters, snippets (B17), config errors. See change: add-ticket-api, add-ticket-api-board-reads. |
| `test-support.test.ts` | The shared fixtures themselves. See change: add-ticket-api. |
| `validate.test.ts` | Checks, comparison base, `--fix-derived`. See change: add-ticket-api. |
| `worker.test.ts` | Worker threads; terminated lock holder. See change: add-ticket-api. |
| `write-transaction.test.ts` | Restore, journal, clock, confinement. See change: add-ticket-api. |
