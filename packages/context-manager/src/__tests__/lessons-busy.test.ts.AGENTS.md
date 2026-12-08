# lessons-busy.test.ts — index

lessons.db busy (X6): second `node:sqlite` connection holds `BEGIN IMMEDIATE`; reindex deferred, one `[context-manager] lessons reindex deferred (index busy)`, search `stale` with existing hits; after release the next write is found. 10 ms probe max gap < 100 ms moved to `lessons-busy.budget.test.ts` (same setup, same assertion). Task 8.4b. See change: migrate-budget-assertions. See change: context-manager-kernel.
