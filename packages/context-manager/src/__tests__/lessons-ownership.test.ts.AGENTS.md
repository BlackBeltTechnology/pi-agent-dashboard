# lessons-ownership.test.ts — index

Claim ownership (review B2): stale takeover only under `<claim>.takeover` (live lock → `building`, claim untouched; lock older than 5 s expires; live claim never takes the lock); purge holds this process's claim at `closeDb` and through delete; stale-claimed store purges; overlapping local purges run serially (`closeDb(hold)`,`acked`,`unhold` ×2). See change: context-manager-kernel (review B2).
