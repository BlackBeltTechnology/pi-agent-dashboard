# Proposal

## Why

After a dashboard server restart, a flow that is still running in pi disappears from the flow panel, and a run the user had **aborted** days earlier comes back in its place. There are two causes, both reproduced on a real session (`01a2135b…`: 8 runs, live run `d585f5b9`, aborted run `9eb020f0` shown instead):

1. pi-flows restarts its event `seq` at 0 in every pi process, and core replay sorts all persisted `flow-event` records by `seq` alone. Records from different runs interleave. The flows plugin folds them into one `flowState`, so an old terminal run ends up last and freezes out the live run's events.
2. The default replay window (`maxReplayEvents` 2000, `head-tail`) sends only the tail of a long session. The live run's low-`seq` records, including its `flow_started`, land in the unloaded gap, so the client cannot rebuild the run from replayed events at all.

## What Changes

- **Flows plugin only. No core change.** `packages/shared`, `packages/server`, `packages/client` and `packages/extension` stay untouched. All work lives in `packages/flows-plugin/src/` (client, server and bridge).
- **Per-run reduction.** The plugin client reduces each flow event into the state of its own `runId`, so cross-run interleaving no longer corrupts any run. `flow_summary_ready` (which has no `runId`) applies to the run the slot shows. Events without a `runId` keep today's behaviour, and a dismiss without a `runId` still clears everything.
- **Slot = latest-started run.** The slot shows the run with the latest `flow_started` timestamp that is not dismissed, and nothing when that run is dismissed. This is today's single-slot rule, now independent of `seq` order.
- **Live run reattaches.** Whenever the flows bridge (inside pi) receives the existing report request (`dashboard-flows:report-files`), it also reports the run that is actually active. It rebuilds that run's state from its own session entries and sends one `flow_run_snapshot` event, budgeted at 192 KiB and stored intact through a plugin store policy. The server already sends that request to every live session after a restart. The client also sends the existing `flow.request-catalog` once when it sees an event for a run whose start it never saw. There is no new action and no new `emits` entry.
- **Runs the user closed stay closed.** Close already persists a `flow-run-close`. Clicking **Abort** on a running run (panel header or running-flow pill) now also dismisses that run by `runId`, so it never reopens, live or after a restart. Runs cancelled outside the dashboard stay visible until closed.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `flow-summary-view`: "Dismissal survives replay" also covers runs aborted from the dashboard. Adds per-run reduction, slot selection by start time, and live-run reattachment through a bridge snapshot.
- `flow-controls`: "Abort flow button" also dismisses the aborted running run by `runId`.
- `flows-running-status-pill`: the pill's Abort also dismisses the aborted running run by `runId`.
- `flow-event-bridge`: the bridge declares a live `flow:run-snapshot` channel and reports the active run on each report request.

## Impact

- Client: `packages/flows-plugin/src/client/FlowsSessionStateContext.tsx` (per-run reduction, slot selection, snapshot seeding, orphan list), new `useRunReattach` hook (bounded orphan re-ask), `flow-idle-state.ts` `findRunning` and `FlowsContextGroup.tsx` `deriveChipFlow` (latest-started running run), `FlowDashboard.tsx` and `SessionFlowActions.tsx` (Abort also dismisses).
- Plugin server: `packages/flows-plugin/src/server/index.ts` registers a store policy that keeps `flow_run_snapshot` intact (the generic caps would collapse it). The existing `startServerStartAsks` and `flow.request-catalog` paths deliver the report request.
- Bridge: `packages/flows-plugin/src/bridge/flow-event-forward.ts` (new channel) plus a run-snapshot reporter (active-run tracking, snapshot from `ctx.sessionManager.getEntries()`), hooked to `dashboard-flows:report-files`.
- Shared plugin code: serialize/deserialize/trim for `FlowState` next to `packages/flows-plugin/src/flow-reducer.ts`, and an optional `historyTrimmed` field in `types.ts`. The reducer itself is unchanged.
- No persistence-format change. The `flow-run-close` entry and the `flow.dismiss-summary { runId }` relay already exist (`persist-flow-run-close`).

## Discipline Skills

- `systematic-debugging`: the root cause was reproduced from a real session JSONL, and regression tests pin that `seq` layout and the windowed replay.
- `doubt-driven-review`: slot selection and the bridge snapshot change which run the user sees.
- `performance-optimization`: the snapshot replaces up to about 2 MB of raw run records, so its size is budgeted.
