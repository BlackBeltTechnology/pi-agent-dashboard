# Proposal

## Why

Disk filled on both dashboard hosts. A full disk then lost session metadata writes, and nothing bounds or retires the logs that filled it.

| Evidence | Local (verified) | Remote (earlier audit, not re-verified) |
|---|---|---|
| `ENOSPC` lines in `server.log` | 729 (701 lines name `.meta.json.tmp`) | 381 |
| Keeper logs | 12.98 GB reclaimed (`/api/health` `reclaimedBytes`), only after setting `keeperLog.maxBytes` to 1 MiB; 6515 files / 895 MB remain | 1.48 GB |
| `server.log` size, never rotated | 132 MB | 61 MB |
| `quota unavailable` lines | 393,557 of 1,465,788 | 83% of last 200k |

Causes, from the code:

- `meta-persistence.ts` `writeNow` deletes the pending entry, then writes with no `try/catch`. The data is lost and the error escapes as `uncaughtException`. The same throw aborts `flushAll` for the remaining sessions. `setLiveness` also drops the queued entry before writing.
- `keeper-manager.ts` `sweepKeeperLogs` skips dead logs below `maxBytes` (128 MiB), runs once per boot, and has no age or total budget.
- `quota-plugin` `computeQuota` warns on every failing fetch; the client polls every 60 s.
- `server.log` is handed to the detached server as stdout/stderr and no code rotates it.

## What Changes

- A failed `.meta.json` write keeps its pending entry and retries with capped backoff. No uncaught exception; one failure no longer aborts the flush.
- Keeper-log sweep gains an age limit (proposed 7 days) and a total-size budget (proposed 1 GiB) for dead sessions, and repeats while the server runs (proposed hourly). It still truncates and never unlinks keeper logs. **BREAKING (behavior):** dead-session keeper logs older than the limit are emptied by default.
- `/api/health` `keeperLogs.reclaimedBytes` becomes the total since server start.
- `server.log` is rotated in place (copy to `server.log.1`, truncate) at a size cap (proposed 50 MiB).
- Quota failures are logged when a provider's state changes, not on every poll.
- Spec drift fixed in passing: the sweep spec now states the existing pruning of empty, idle launch logs.

Non-goals (deferred): unlinking keeper logs; retry for the `setDisplayPrefsOverride` / `setProcessDrawerCollapsed` writers; other bottlenecks from the audit.

## Capabilities

### New Capabilities
- `server-log-maintenance`: size bound and single-generation rotation of the dashboard server log.

### Modified Capabilities
- `keeper-log-maintenance`: age and total-size retention, periodic sweep, cumulative `reclaimedBytes`, new options.
- `meta-json-session-cache`: failed writes are retained and retried; persistence errors stay contained.
- `provider-quota-surfacing`: failure logging is change-only.

## Impact

- Code: `packages/server/src/persistence/meta-persistence.ts`, new `persistence/server-log-rotation.ts`, `rpc-keeper/keeper-manager.ts`, `spawn-process/process-manager.ts`, `server.ts`, `packages/shared/src/config.ts`, `packages/quota-plugin/src/server/index.ts`.
- Config, additive: `keeperLog.retentionDays`, `keeperLog.maxTotalBytes`, `keeperLog.sweepIntervalMinutes`, `serverLog.maxBytes`.
- Builds on archived `fix-runaway-keeper-log-growth` (truncate-never-unlink kept; its once-per-boot limit is lifted) and `keeper-log-toggle-gates-all-output` (no log is created that was not before).
- No new dependency. No data migration.
- Docs: none - no UI, CLI or settings-panel change; config keys and retention go to `docs/faq.md`, `docs/architecture.md` and `CHANGELOG.md`.

## Discipline Skills

- `systematic-debugging`: rotation across an inherited file descriptor can silently do nothing; require measured evidence.
- `doubt-driven-review`: truncating logs is irreversible; review the liveness gate and defaults before they ship.
- `observability-instrumentation`: retry, sweep and rotation outcomes must be visible without flooding the log.
- `performance-optimization`: the repeating sweep walks about 7,000 files and must not stall the event loop.
- `review-code`: before commit.
