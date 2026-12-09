# Proposal

## Why

The producer `pi-dashboard-subagents` (0.8.x) runs a background agent again when it is steered: run N+1 runs on the same agent id, after a completed or a failed run N. The dashboard kept the row terminal and dropped run N+1's frames. The row read "Completed" with run N's result while the agent was still working. This was observed live on 2026-12-09 (`bg-3f9101`: the panel showed run 4's result while run 6 ran a Maven build). The producer issue is BlackBeltTechnology/pi-dashboard-subagents#5.

The cause is that every "is it open?" check treated *any* terminal frame as final:

- the client `started` guard (`client/sessionEventReducer.ts`);
- the server heal, replay carry and store pin (`findOpenSubagents`, `terminalBeforeTail`, `pinnedFor`);
- the liveness reconcile, which acts on live rows only (`reconcilable()`).

This change was split out of `background-subagent-ux` because a reducer rule alone is not enough.

## What Changes

- **Run boundary.** Each producer run gets a fresh spawn slot. A frame whose `details.slotGrantedAt` is later than the row's stored value belongs to a new run. A frame with the same or an earlier value belongs to the current run or an earlier one.
- **Revive rule (client).** A `subagent_started` of a new run revives a `completed` or `failed` row. The row goes back to running, resets `startedAt`, and drops the previous run's result. A late progress frame of the finished run, which has the same `slotGrantedAt`, is still ignored.
- **Stale end (client).** A real `subagent_completed` or `subagent_failed` whose `slotGrantedAt` is earlier than the live row's does not end the row. Such an end can arrive late when it was deferred on a saturated socket.
- **Order-aware server.** "Has a terminal frame" becomes "the latest lifecycle frame is terminal" in three places:
  - `server/session-end-heal.ts` (`findOpenSubagents`);
  - `server/replay-carry.ts` (head and gap selection);
  - `server/store-policy.ts` (`pinnedFor`).

  `server/delivery-policy.ts` needs no change. Its deferred end copy already keeps `slotGrantedAt`, which the stale-end rule reads.
- **Reverse ghost.** A background row shown terminal while a registry snapshot lists it `running` is revived. This happens when the next run's `subagent_started` was lost. The snapshot must be taken no earlier than the row's latest frame, so the end frame now also stamps `lastFrameAt`.

Out of scope:

- a producer-sent run number (proposed in pi-dashboard-subagents#5);
- forwarding `subagents:idle`;
- per-run elapsed time beyond the `startedAt` reset.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `subagent-run-lifecycle`: steered runs revive the row, and a stale end does not end the next run.
- `session-end-orphan-heal`: open means that the latest lifecycle frame is not terminal.
- `subagent-live-timeline`: the windowed replay carry follows the latest lifecycle frame.
- `subagent-liveness-reconcile`: reverse-ghost revive from a registry snapshot.

## Impact

- Code: `packages/subagents-plugin/src/client/sessionEventReducer.ts`, `client/toolRowFinalizer.ts`, `server/session-end-heal.ts`, `server/replay-carry.ts`, `server/store-policy.ts`. No producer change and no core change.
- Tests: `src/__tests__/event-reducer.background-continue.test.ts`, `src/server/__tests__/multi-run-liveness.test.ts`.
- Depends on `background-subagent-ux` (archived 2026-11-30).

## Discipline Skills

- `doubt-driven-review`: cross-boundary ordering contract (replay, carry, delivery, heal).
- `systematic-debugging`: root-caused from live session data (`bg-3f9101`).
