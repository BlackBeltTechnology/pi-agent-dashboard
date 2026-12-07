# lessons-write-marker.test.ts — index

Round 6 B3: builder = child frozen at `publish` (after it enumerated), writer = this process via `lessonsOnToolResult`. Cases: write after enumeration + before publish → `lessons.writes` line `<ms> <pid>`, the builder's one search returns both lessons (follow-up reindex before synced); marker older than the walk → no extra reindex, still correct; db present → hook records nothing. See change: context-manager-kernel (review r6 B3).
