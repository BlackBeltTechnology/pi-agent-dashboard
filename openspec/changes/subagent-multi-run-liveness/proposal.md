# Proposal

## Why

The producer `pi-dashboard-subagents` (0.8.x) runs a background agent again when it is steered (run N+1 on the same agent), after both completed and failed runs. The dashboard keeps the row terminal and drops run N+1's live text. The row reads "Completed" with run 1's result while the agent works (the `started` terminal guard, `packages/subagents-plugin/src/client/sessionEventReducer.ts:154`).

This was split out of `background-subagent-ux` after three doubt-review cycles showed that a reducer rule alone is unsound.

## What Changes

To be designed (draft scope, from the `background-subagent-ux` review findings):

- **Revive rule.** Decide how a background row is revived for run N+1 after a `completed` **or** `failed` run (producer parks both idle: `agent.ts:2575-2576`, `background.ts:226-248`). The rule must tell a new run's `subagents:started` apart from a progress tick on the same channel (`events.ts:361-379`; progress is flushed before an outcome, `agent.ts:2571-2572`). It must be safe against:
  - end frames deferred under a saturated socket (`server/delivery-policy.ts`);
  - snapshot verdicts landing after the next `started`.
- **Order-aware plugin server.** "Has a terminal frame" becomes "terminal with no later started" in:
  - `server/session-end-heal.ts` (`findOpenSubagents`);
  - `server/replay-carry.ts` (`terminalBeforeTail`);
  - `server/store-policy.ts` (`pinnedFor`);
  - `server/delivery-policy.ts`.
- **Reverse ghost.** A row `completed` while the producer lists the agent `running` (a dropped `started`) is healed by a snapshot. Today `reconcilable()` acts on live rows only (`toolRowFinalizer.ts:~446`).
- **Possibly** forward `subagents:idle`, and elapsed time per run (`runStartedAt`).
- **Specs likely touched:** `subagent-run-lifecycle`, `session-end-orphan-heal`, `in-memory-event-buffer`, `subagent-live-timeline`, `subagent-liveness-reconcile`, and `subagent-live-detail-reliability` (late-tick rule for background rows).
- Mock reference: `openspec/changes/archive/2026-11-30-background-subagent-ux/mockups/2026-11-30-agent-control-ux` frames "Subagent states", "Bug repro" and the detail page's run-2 Proposed pane.

## Capabilities

### New Capabilities

<!-- to be decided in planning -->

### Modified Capabilities

- `subagent-run-lifecycle`: steered runs revive the row (capability introduced by `background-subagent-ux`).

## Impact

- `packages/subagents-plugin/src/client/` (reducer, finalizer) and `packages/subagents-plugin/src/server/` (heal, carry, store, delivery policies). No producer change.
- Depends on `background-subagent-ux`.

## Discipline Skills

- `doubt-driven-review`: cross-boundary ordering contract (replay, carry, delivery, heal).
- `systematic-debugging`: if a bug surfaces mid-implementation.
