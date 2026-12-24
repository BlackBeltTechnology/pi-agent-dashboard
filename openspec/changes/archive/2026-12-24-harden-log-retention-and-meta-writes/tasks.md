# Tasks

## 1. Failed sidecar writes are retried
Blocked by: none

- [x] 1.1 Write failing tests at seam `createMetaPersistence({ writeMeta, log })` in `server/src/__tests__/meta-persistence-retry.test.ts`: retain and succeed after `ENOSPC`, delay doubles and caps at 60 s, `save()` during backoff, liveness overlay survives `save()`, `flushAll` continues past a failure and logs the unwritten count, `flush` rethrows and retains, one failure and one recovery line. Verify they fail.
- [x] 1.2 Add the optional seam and implement design D1 in `meta-persistence.ts`; verify 1.1 and the existing meta-persistence and archive tests pass.
- [x] 1.3 Update the `AGENTS.md` row and add a `CHANGELOG.md` line; verify both name the retry behaviour.

## 2. Old and over-budget keeper logs are reclaimed at boot
Blocked by: none

- [x] 2.1 Write failing tests at seam `loadConfig` (`shared/src/__tests__/config-keeper-log.test.ts`): three new keys, defaults, invalid values, explicit `0`. Verify they fail.
- [x] 2.2 Write failing tests at seam `createKeeperManager` (`keeper-log-maintenance.test.ts`): age limit, oldest-first budget, live and fresh logs untouched, live-only over budget, `0` disables, nothing unlinked, unsafe test home. Verify they fail.
- [x] 2.3 Parse the keys in `config.ts`, add the selection rule to `keeper-manager.ts`, pass options from `getKeeperManager`; verify 2.1, 2.2 and existing keeper tests pass.
- [x] 2.4 Run `doubt-driven-review` on the selection rule and defaults before it stands; verify findings are resolved or recorded in design.md.
- [x] 2.5 Add `docs/faq.md` entry (limits, how to keep logs) via DocScribe, `CHANGELOG.md` breaking note and `AGENTS.md` rows; verify the key names match the code.

## 3. The sweep repeats without stalling the server
Blocked by: 2

- [x] 3.1 Write failing fake-timer tests at seams `createKeeperManager` and `/api/health`: repeat sweep reclaims without restart, no overlap, `0` interval, timer stopped, `reclaimedBytes` accumulates. Verify they fail.
- [x] 3.2 Implement the async sweep and schedule (design D3), start it after the boot sweep in `server.ts`, stop it on server stop; verify 3.1 passes.
- [x] 3.3 Time one repeat sweep over a 7,000-file temp directory with an event-loop delay probe; verify no stall above 50 ms and record the numbers in the change.
- [x] 3.4 Delegate promotion of D2 to `docs/architecture.md` to DocScribe; verify the section states truncate-never-unlink and both limits.

## 4. `server.log` stays bounded
Blocked by: none

- [x] 4.1 Write failing tests at seam `rotateServerLog`: over and under cap, copy failure still truncates, truncate failure contained and logged once, `0` disables, unsafe test home. Verify they fail.
- [x] 4.2 Write a failing test with a real detached child holding the log as inherited `"a"` stdout: after rotation its next write lands in a small `server.log`. Verify it fails.
- [x] 4.3 Implement `persistence/server-log-rotation.ts`, parse `serverLog.maxBytes`, run it at boot and every 60 s from `server.ts`; verify 4.1, 4.2 and config tests pass.
- [x] 4.4 (deferred to the PR's CI run, checked before merge) Run 4.2 on Windows (`ci-windows-server-log.yml`); verify it passes, or record the observed limitation in design.md and the faq.
- [x] 4.5 Delegate promotion of D4 (and D1) to `docs/architecture.md` to DocScribe; add faq, `CHANGELOG.md` and `AGENTS.md` rows; verify they mention `server.log.1`.

## 5. Quota failures log once per state
Blocked by: none

- [x] 5.1 Write failing tests at seam `computeQuota` in `quota-engine.test.ts`: repeat, reason change, recovery, throwing fetcher, opt-out reset, no token in lines. Verify they fail.
- [x] 5.2 Implement design D5 in `quota-plugin/src/server/index.ts`, reset state in `_resetQuotaRetention`; verify quota tests pass.
- [x] 5.3 Update the `AGENTS.md` row and `CHANGELOG.md`; verify both state change-only logging.

## 6. Integration
Blocked by: 1, 2, 3, 4, 5

- [x] 6.1 Run `npm test`, `npm run quality:changed` and `openspec validate harden-log-retention-and-meta-writes --strict`; verify all pass.
- [x] 6.2 Verify on a live instance (done on an isolated one: own HOME and ports, no restart of a user's server): `server.log` rotates and keeps receiving lines, `/api/health` `keeperLogs.totalBytes` is within budget (live logs excepted), and quota lines no longer repeat.
- [x] 6.3 Run `review-code` on the diff; verify no open blocking finding.

## Workflow follow-up

- After archive, update the `## Purpose` of `openspec/specs/keeper-log-maintenance/spec.md`: it still says one startup sweep of oversized logs, and a delta cannot change it.
