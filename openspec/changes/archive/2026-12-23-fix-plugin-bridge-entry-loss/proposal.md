# Stop losing plugin bridge entries from pi's packages[]

## Why

Every dashboard plugin bridge can vanish from `packages[]` in `~/.pi/agent/settings.json` while the dashboard still lists it as registered (#1362). pi then loads no plugin bridge until the next server restart. Two defects combine:

1. `registerBridgeExtension` drops dashboard paths without `<path>/package.json`. Plugin bridges are registered as files (`…/bridge/index.ts`), so this removes all of them, on every server start and every Electron launch or runtime switch. Startup adds them back a moment later.
2. The server caches pi's package manager with the settings it loaded. pi replaces the whole `packages[]` from that snapshot, so an install, remove or move writes back a list from before the bridges were added.

Both are reproduced by tests. That they caused the reported case is inferred: the report shows the same lost entries and a package install 8 minutes after a server start.

## What Changes

- `registerBridgeExtension` keeps a path that is an existing file.
- Package operations that write settings load them fresh instead of using the cached package manager. Read-only listing keeps the cache.

Out of scope: repairing entries at runtime, and a health or doctor warning for a missing entry (suggestions 2 and 3 in #1362). Another process that writes a stale list, or a settings change while an install is running, can still lose entries until a restart.

## Impact

- Compatibility: no format or API change. A settings file that already lost its entries is repaired by the restart that installs this fix.
- Performance: each package operation pays one package-manager start, which can take seconds on Windows.
- Migration: none. Rollback: revert the commit.

## Discipline Skills

- `systematic-debugging`: the issue named no confirmed writer.
- `review-code`: before commit.
