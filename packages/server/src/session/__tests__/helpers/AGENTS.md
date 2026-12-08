# DOX — packages/server/src/session/__tests__/helpers

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `session-diff-git-repo.ts` | Real-git repo builders for session-diff event-loop suites. Exports `git(cwd,...args)`, `MiB`, `makeManyFilesRepo()` (80 small + one 4 MiB dirty file), `makeBigRepo(prefix,bigBytes,small)`; both return `undefined` when git is unavailable. Shared by `session-diff-eventloop.test.ts` + `.budget.test.ts`. See change: migrate-budget-assertions. |
