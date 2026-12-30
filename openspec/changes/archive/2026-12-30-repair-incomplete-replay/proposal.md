# Proposal

## Why

When a bridge's socket closes in the middle of a replay, the server keeps an incomplete history and never repairs it.

- The server records the entry count and leaf when the register arrives, before the replay does.
- On the next register the same count and leaf match, so it keeps its stored events and drops the whole new replay.
- The missing messages stay missing in every browser until a new entry changes the count or leaf.

Reproduced with a real server: a replay cut off after 1 of 6 events, followed by a complete one, left 1 event stored.

## What Changes

- The bridge-learned skip also requires that the replay of that earlier register ended with `replay_complete`. Otherwise the server wipes and takes the new replay (log reason `incomplete-replay`).
- "The store is complete" and "plugins have seen the replay" are tracked separately. A session that only timed out keeps its complete store, so browsers get no extra reset.
- Mockup: skipped — no visual change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `incremental-event-sync`: condition for skipping the wipe.

## Discipline Skills

- `systematic-debugging`: the cause was reproduced before the fix.
- `stable-tests`: reconnect tests with a real server.

## Impact

- Server `hydration-state.ts`, `event-wiring.ts`. No protocol change; depends on `negotiate-bridge-replay` for the per-session replay record.
- Compatibility: every bridge that sends `leafEntryId` also sends `replay_complete`. A lost `replay_complete` costs one extra wipe and replay.
- Migration: none. Rollback: revert.
- Docs: `docs/architecture.md` (Reconnect recovery).
