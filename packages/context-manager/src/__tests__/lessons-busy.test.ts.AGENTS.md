# lessons-busy.test.ts — index

lessons.db busy (X6): second `node:sqlite` connection holds `BEGIN IMMEDIATE`; 10 ms probe max gap < 100 ms; reindex deferred, one `[context-manager] lessons reindex deferred (index busy)`, search `stale` with existing hits; after release the next write is found. Task 8.4b. See change: context-manager-kernel.
