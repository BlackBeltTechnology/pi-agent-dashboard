# __tests__/session-diff.perf.test.ts — index

#P1: `buildSessionDiff` + git enrichment over a REAL temp repo with 200 changed files (server `MAX_FILES`); asserts all 200 files come back on 20 sequential runs, no timing. The p95 < 300 ms bound is split to `session-diff.budget.test.ts` (shared repo builder `helpers/session-diff-repo-kit.ts`). Own file because `session-diff.test.ts` mocks git + `node:fs`. See change: add-composer-dock (task 4.3, 10.24), migrate-budget-assertions (B-srv-131).
