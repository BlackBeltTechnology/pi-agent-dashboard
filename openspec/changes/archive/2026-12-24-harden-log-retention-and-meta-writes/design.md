# Design

## Context

See proposal.md - Why. Constraints from the code:

- `save()` writes the whole sidecar. `sessionToMeta` omits liveness fields; `writeNow` carries them forward from disk.
- `flush()` is called by archive inside a `try`; a throw makes the archive report failure.
- The archived keeper design (D5) forbids unlinking: no liveness check can prove no process holds a log. Once-per-boot was a scope limit, not a safety rule.
- A synchronous stat walk of 10k files measured about 450 ms (comment in `keeper-manager.ts`).
- `launchDashboardServer` opens `server.log` with `"a"` and passes the fd to the detached child. The Electron `launch-source` lines also append. Several servers under one `HOME` share the file.

## Goals / Non-Goals

**Goals:** no lost metadata on transient write errors; bounded log disk use on a long-running server; log lines that carry information.

**Non-Goals:** as in proposal.md. No change to how any process is spawned.

## Decisions

### D1 — Meta write: retain until success (durable)

Context: the entry is deleted before an unguarded write.

```mermaid
stateDiagram-v2
    [*] --> Debouncing: save()
    Debouncing --> [*]: write ok
    Debouncing --> Retrying: write throws
    Retrying --> Retrying: still failing (1s, 2s, 4s ... 60s)
    Retrying --> [*]: write ok, log recovery
    Retrying --> Retrying: save() replaces snapshot, keeps timer
```

Choice:
- Delete the entry only after `writeSessionMeta` returns. Retry without an attempt limit; delay doubles to a 60 s cap. Memory is bounded by one entry per session file.
- Liveness fields from `setLiveness` are held as an overlay on the entry, so a later `save()` cannot drop them. `setLiveness` goes through the same write routine and does not throw.
- The timer path and `flushAll` never throw. `flush()` retains the entry, then rethrows, so archive behaves as today.
- Log once when a session starts failing and once when it recovers.

Rejected: `try/catch` and drop (loses data); retry limit (a disk can stay full for hours); durable queue on disk (the disk is what failed).

### D2 — Keeper retention: same action, two more triggers (durable)

Context: 128 MiB per file bounds nothing across thousands of dead sessions.

Choice: eligibility stays "no live keeper and idle at least 5 min". An eligible log is truncated when it is at or above `maxBytes`, or non-empty and older than `retentionDays`. Then, while all keeper logs together exceed `maxTotalBytes`, eligible logs are truncated oldest first. Live logs count toward the total but are never touched. One selection generator (`selectReclaimable`) decides for both executors; a log that cannot be truncated stays in the total and the next oldest is offered. `0` disables a limit.

Rejected: unlinking (would drop D5 safety; file count stays high, an accepted cost); lowering `maxBytes` (also caps live logs); a separate retention job (two liveness rules would drift).

### D3 — Repeat sweeps are asynchronous

Boot keeps the existing synchronous `sweepKeeperLogs()`. The repeat uses the existing async listing plus `fs/promises.truncate`, single-flight, on an `unref`'d timer stopped with the server, and re-reads the PID sidecar and re-stats the file right before each truncate. `reclaimedBytes` accumulates.

Measured on macOS arm64 (load average about 40), 7,000 logs of 2 kB, three runs, 5 ms event-loop delay probe: nothing to reclaim, 81-219 ms wall, longest stall 8 ms; all 7,000 reclaimed, 4.2-4.5 s wall, longest stall 32 ms. The one-time synchronous boot sweep of 7,000 expired logs took 1.7-1.9 s; later boots 0.14 s.

### D4 — `server.log`: copy then truncate, by path (durable)

Context: the fd belongs to a child whose parent has exited; renaming moves the inode under every writer.

```mermaid
sequenceDiagram
    participant W as Writers (fd opened "a")
    participant R as Rotator (server)
    participant F as server.log
    participant O as server.log.1
    W->>F: append
    R->>F: stat (at boot, then every 60 s)
    Note over R: size >= serverLog.maxBytes
    R->>O: copyFile (async, replaces)
    R->>F: truncate to 0
    W->>F: append continues at offset 0
```

Choice: path-based, so it works whether or not this server's own stdout is the log. `O_APPEND` writers resume at the new end. If the copy fails (full disk), truncate anyway: reclaiming beats keeping history. Skipped under `isUnsafeTestHomeScan()`.

Rejected: rename at launch (never bounds a running server; moves the inode under other servers); in-process file logger (rewrites every `console` path, misses native and child output); external `logrotate` (not on macOS or Windows by default).

### D5 — Quota: log transitions

One line when a provider's failure reason appears or changes, one `info` line on recovery; state cleared on opt-out. The `quota fetch threw` line follows the same rule.

## Seams under test

- `createMetaPersistence({ writeMeta, log })` (new: needed to inject `ENOSPC`): catches retention, backoff, overlay; misses real filesystem errors.
- `createKeeperManager(options)` sweep methods: catches selection and liveness; misses Windows truncation and server timer wiring.
- `GET /api/health` `keeperLogs`: catches cumulative reporting; misses log content.
- `rotateServerLog(options)` (new module) with a real detached child writing through an inherited `"a"` fd: catches offset behaviour on the host OS; misses other OSes.
- `computeQuota(config, auth, logger)`: catches log cadence; misses client polling.
- `loadConfig` parsing: catches defaults and explicit `0`; misses runtime use.

## Risks / Trade-offs

- A wrong liveness verdict empties a log still wanted → truncation detaches no writer; 5 min age gate; `0` disables retention.
- A retried snapshot can overwrite a `mergeSessionMeta` made while it waited → every `save()` already overwrites; the next session update replaces the snapshot.
- A retry after a session directory was removed recreates it with an orphan sidecar → possible today within the debounce window; accepted.
- Entries still failing at shutdown are lost → report the count in the shutdown log.
- Lines written between copy and truncate are lost → accepted, as with `logrotate copytruncate`.
- A shell redirect with `>` (not append) would leave a sparse file that rotates repeatedly → every in-repo opener appends; document it.
- Windows truncate of an open log may be refused → warn once and continue; verify on Windows.

## Migration Plan

Deploy by server restart (extension unaffected). No data migration; new keys have defaults.

First start after upgrade: `server.log` is copied to `server.log.1` (replacing any existing one, so allow one log size of free space) and truncated; dead keeper logs older than 7 days are emptied. To keep them, copy them first or set `keeperLog.retentionDays` and `keeperLog.maxTotalBytes` to `0`.

Compatibility: `/api/health` keeps its fields; only the meaning of `reclaimedBytes` widens. Older versions ignore the new keys.

Rollback: revert and restart. No on-disk format changes. Truncated log content cannot be recovered.

## Open Questions

- Are 7 days, 1 GiB, hourly and 50 MiB the right defaults? Values only; no spec shape changes.

## Review of the selection rule (task 2.4)

Adversarial review of `selectReclaimable`, both executors and the defaults, 8 findings. Fixed: launch-log prune acted on a stale listing; a throw outside the rotation `try` could have stopped the checks; a tick during a slow sweep reported it twice; a failed startup leaked both timers; truncate failures were silent (now one line per sweep); a live oversized log written moments ago was missing from `skippedLive`; negative option values now mean "off". No finding against the liveness gate or the defaults.
