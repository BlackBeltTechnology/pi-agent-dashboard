# lessons-write-marker.test.ts — index

Round 6 B3: builder = child frozen at `publish` (after it enumerated), writer = this process via `lessonsOnToolResult`. Cases: write after enumeration + before publish → `lessons.writes` line `<ms> <pid>`, the builder's one search returns both lessons (follow-up reindex before synced); marker older than the walk → no extra reindex, still correct; db present → hook records nothing. See change: context-manager-kernel (review r6 B3).

R7 B3: the marker is now a generation (size of `lessons.writes`) compared with `lessons.indexed-gen`; see `lessons-write-generation.test.ts`. See change: context-manager-kernel.
R7 follow-up: the hook records every write (db present too); the old "db present records nothing" case is replaced by "appends one more record". Two-process case in `lessons-write-generation.test.ts`.
