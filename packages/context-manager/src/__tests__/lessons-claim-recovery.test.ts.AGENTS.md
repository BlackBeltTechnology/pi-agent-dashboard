# lessons-claim-recovery.test.ts — index

Claim recovery (X11): live unrelated child PID in `<db>.build-claim`, leftover `<db>.tmp-<pid>`+`-wal`; mtime 5 s → `building`, no build, temp untouched; 31 s → claim replaced by this process, foreign temps gone before `runIndexAtomic` (spy order), one build, hits. Task 8.4e. See change: context-manager-kernel.
