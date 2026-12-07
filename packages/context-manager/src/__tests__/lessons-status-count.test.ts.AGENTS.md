# lessons-status-count.test.ts — index

Status count is session-owned (review r3 B7): warm `lessonsCount` as the only operation → shutdown requests `closeDb` + `release`; a pending count is cancelled (`unavailable`). See change: context-manager-kernel.
