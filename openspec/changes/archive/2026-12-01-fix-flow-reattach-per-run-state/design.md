# Design

## Context

See proposal.md for the Why. Current state, verified against code and the real session `01a2135b…`:

- pi-flows persists `flow-event` entries `{ seq, eventType, data }`. `seq` is a per-pi-process counter: every process begins again at 0, and `seedSeq` is used only for orphan reconciliation (`pi-flows/extensions/flow-engine/flow-tui.ts:807`). Within one run `seq` only increases. Run-observer events are stamped with `data.runId` (`flow-tui.ts:596-600`), and so is the orphan-reconcile `flow:complete` (`flow-tui.ts:837`). The exceptions are a dispatch rejection (`flow:complete { status: "rejected" }`, no `runId`; `pi-flows/extensions/flow-engine/index.ts:567`) and `flow:summary-started` / `flow:summary-ready` (live-only, no `runId`; `packages/flows-plugin/src/bridge/flow-event-forward.ts:48-50`).
- Core replay sorts all declared plugin records by `seq` alone, appends them after the message events, and stamps the entry timestamp (`packages/shared/src/state-replay.ts:316-320`). **Core is out of scope**: the user requires a fix that lives in the flows plugin only.
- Replay is windowed by default (`maxReplayEvents` 2000, `head-tail`; `packages/shared/src/memory-limits.ts:111`). The gap loads only on scroll. Carried gap events reach only plugin slices (`packages/client/src/lib/chat/event-reducer.ts:1825`), and the flows plugin reads the raw stream (`useSessionEvents`).
- `reduceFlowsSessionState` folds every flow event into one `flowState` (`packages/flows-plugin/src/client/FlowsSessionStateContext.tsx:84-140`). `reduceFlowEvent` returns `null` for per-step events without a seeded run (`flow-reducer.ts:473`) and freezes per-step events once terminal (`flow-reducer.ts:370,406`).
- The plugin server asks every live session's bridge to report after a server restart and re-asks for 60 s until the **catalog** reports (`packages/flows-plugin/src/server/flow-catalog.ts:99-117`). Clients ask through `flow.request-catalog`, with one shared per-session limit of 2 s (`flow-catalog.ts:63-70`). The bridge answers `dashboard-flows:report-files` through debounced publishers (`bridge/flow-catalog-publisher.ts:116-127`, `bridge/flow-files-reporter.ts:34`).
- Plugin bridge forwarding (`packages/extension/src/plugin-event-forward-registry.ts:211-241`): `live` channels are dropped while not ready or connected. `stream` channels are retained per key and flushed in order, and they queue behind a non-empty buffer.
- The server store applies generic caps to every event that has no owner store policy: strings capped at 4000, arrays over 20 replaced by a marker, anything deeper than depth 4 replaced by a marker, and a 256 KiB ceiling (`packages/server/src/persistence/memory-event-store.ts:790-810,1064,1120`). An owner `PluginStorePolicy.bound` that returns the event skips those caps (`memory-event-store.ts:1085-1098`; precedent `packages/subagents-plugin/src/server/index.ts:131`).
- A full run's raw records reach about 2 MB, about 1.4 MB of that `flow_tool_result` (measured on run `d585f5b9`).
- Abort sends only `flow.abort` (`FlowDashboard.tsx:814`, `SessionFlowActions.tsx:97`). Close sends `flow.dismiss-summary { runId }` (`FlowDashboard.tsx:818`), persisted as `flow-run-close` (`flow-event-forward.ts:83-91`).

## Goals / Non-Goals

**Goals:**
- A run still live in pi reattaches after a server restart, a browser refresh or a windowed replay, keeping its cards.
- A run the user closed or aborted in the dashboard never reappears.
- The existing single-slot semantics and tests (`packages/flows-plugin/src/__tests__/FlowsSessionStateContext.test.tsx` T1–T4) hold, including the frozen `EMPTY_STATE` return.

**Non-Goals:**
- Any change outside `packages/flows-plugin/`.
- Rebuilding **finished** runs whose records fell into the gap. They stay hidden until the gap loads, as today.
- Hiding runs aborted outside the dashboard (an agent `flow_control cancel`, a TUI abort).
- Recovering the active run after a pi `/reload` mid-run. The bridge's in-memory tracker restarts empty.
- The plugin server `stateStore.flowState` (written, never read for rendering).

## Decisions

**D1: Per-run reduction in `reduceFlowsSessionState`. `reduceFlowEvent` stays single-run.**
Keep `runs: Map<runId, FlowState>`, `startedAt: Map<runId, number>` and `order: Map<runId, number>` (first-seen index, the tie-break). Route each event:
- An event with `data.runId` is reduced against `runs.get(runId) ?? null`. `flow_started` sets `startedAt` from its event timestamp.
- `flow_run_snapshot { runId, startedAt, state }` sets `runs[runId] = deserializeFlowState(state)` and `startedAt[runId] = startedAt`.
- `flow_summary_dismissed` with a `runId` adds to `closedRunIds`. Without one it clears `runs` and the legacy slot (today's T4).
- `flow_summary_started` / `flow_summary_ready` (no `runId`) reduce into the current slot run when its `flowName` matches.
- `flow_complete { status: "rejected" }` (no `runId`) only updates `lastRejection`, as today.
- Any other event without a `runId` (older pi-flows) uses a separate **legacy slot**. It is reduced exactly as today, ranked by its own `flow_started` timestamp, never written into `runs`, and is a normal candidate for `flowState` and `flowStates`. That keeps `flowStates.get(name) === flowState` for runId-less fixtures (`FlowsSessionStateContext.test.tsx:47-60`).
- Only the **last** `flow_run_snapshot` per `runId` is deserialized (a first pass finds it). A snapshot whose `state` is missing or malformed (for example the store's `__truncated` placeholder) is ignored.

The array is seq-ordered (replay, live and a later gap backfill all keep stream order), so a snapshot always follows the replayed records it supersedes.
*Alternative considered:* runId guards inside `reduceFlowEvent`. Rejected because one slot cannot hold the live run's cards once an older run's `flow_started` sorts later.

**D2: The slot is the latest-started run.**
Rank candidates by `(startedAt, order)`, with `startedAt` coming from either `flow_started` or a snapshot. Candidates are the `runs` entries plus the legacy slot.
- `flowState` = the top candidate, or `null` when it is closed. A dismissal empties the slot and never falls back to an older run.
- `flowStates` = for each `flowName`, its top run, and the name is dropped when that run is closed.
- `lastFlowStartedAt` = the greatest `startedAt` across all candidates, snapshots included. This feeds the attach baseline (`flow-idle-state.ts:192-196`, `FlowDashboard.tsx:785`, `useFlowActions.tsx:167`).

`flowStates` is built in ascending rank order, so its iteration order is the rank order. This documented contract lets consumers rank without timestamps. `resolveFlowSlot` (`flow-idle-state.ts:242-270`) currently gives any running entry priority over the slot (`findRunning`, `:227-235`). It is changed to use `flowState` (D2) for the live mode, and `findRunning` / `deriveChipFlow` (`FlowsContextGroup.tsx:50-70`) take the **last** running entry in rank order, which is today's iteration rule on the new order. Every consumer then agrees with D2, and a phantom running run older than the slot run is never shown.
- **Clock slack.** Live `flow_started` events are stamped at forward time and replayed ones at entry time, a few ms apart. `isAttachmentConsumed` (`flow-idle-state.ts:187-192`) therefore compares with a 5 s slack, so a restart never "unconsumes" an attachment.
A newer start always supersedes, so a phantom `running` run (pi died before `flow_complete`) never pins the slot.

**D3: The bridge snapshots the active run on each report request.**
A new bridge module, `bridge/run-snapshot-reporter.ts`:
- **Tracking.** `flow:flow-started` with a `runId` marks `{ runId, flowName }` active. `flow:complete` with the same `runId`, or `session_shutdown`, clears it. A rejection (no `runId`) leaves it alone.
- **Entry reader.** `ctx.sessionManager` is captured on `pi.on("session_start", (_e, ctx) => …)`; this is documented in `docs/extensions.md:1203-1215`.
- **Report.** On `dashboard-flows:report-files`, schedule a build on a 300 ms debounce (the same cadence as `flow-files-reporter.ts`). At build time, re-check that a run is still active, and emit nothing if it completed during the debounce. When a run is active, scan `getEntries()` **backwards** to that run's `flow_started` entry, fold only that run's `flow-event` records (matched on the record's `data.runId`, verified present on every run record of the real session) forward with `reduceFlowEvent`, serialize and trim (D4), and emit `flow:run-snapshot { runId, flowName, startedAt, state }`. With no active run, emit nothing.
- **Channel.** `flow:run-snapshot` → `flow_run_snapshot`, `delivery: "stream"`, `key: "runId"`. A snapshot emitted while the bridge is not ready is retained and flushed in order behind earlier buffered run events, so it is neither dropped nor overtaken.

Because the bridge lives in the same pi process as pi-flows, a replayed or phantom run is never reported.

**D4: Snapshot serialization, trim and storage.**
`serializeFlowState` / `deserializeFlowState` live next to `flow-reducer.ts`: `agents: Map` becomes an entry array, and every string is capped at 4000 characters, the same cap live events already get. `trimToBudget` measures the **whole** snapshot `data` (state plus envelope) against `min(192 KiB, maxEventDataSize − 8 KiB)` and works in order:
1. Replace the oldest `tool` detail entries' `input`/`result` bodies with nothing (keep `toolName`).
2. Then drop the oldest non-log entries.
3. If still over, empty `detailHistory`, except code/code-decision `flow_assistant_text` log entries (`flow-card-status` "Code and code-decision step cards").

When it trims, it sets `state.historyTrimmed = true`, a new optional `FlowState` field (`types.ts`) with no UI change. Cards, statuses, DAG steps, groups and questions are never trimmed.
**Store policy:** the flows plugin server registers `ctx.registerStorePolicy({ bound })`. `bound` returns a `flow_run_snapshot` unchanged (the budget keeps it under the ceiling) and `undefined` for every other event, which keeps today's generic path. `onStored` returns the seqs of earlier `flow_run_snapshot` events with the same `runId`, so the store keeps only the newest snapshot per run (precedent: `packages/subagents-plugin/src/server/store-policy.ts`). Without the policy, the generic caps would collapse `agents` and `detailHistory`. The bridge learns `maxEventDataSize` from nothing, so it budgets against the default 256 KiB. An operator who lowers the ceiling below the budget gets the store's `__truncated` placeholder, which the client ignores (D1).

**D5: Orphan ask with bounded re-ask.**
`reduceFlowsSessionState` also returns `orphanRunIds`: runIds that had an event but no state, no terminal event (`flow_complete`) seen, and are not closed. A finished run whose start is in the gap is therefore never an orphan, because its `flow_complete` sorts into the tail. A hook, `useRunReattach(sessionId)`, is called by **one** host per viewed session: `FlowsContextGroup` (the dock chip, which always mounts for the viewed session; `FlowsContextGroup.tsx:97`). While `orphanRunIds` is non-empty, it sends `flow.request-catalog`: first after one re-ask interval, then every interval, up to the configured attempts per mount. The timings are the catalog timings (`catalog-timings.ts`). It stops once no orphan remains, or when the attempts run out. A new orphan runId restarts the budget. The reducer stays pure. Server rate limiting collapses asks from several hosts.

**D6: Abort closes the running slot run, on the client side.**
When `flowState` (the slot run) is `running`, has a `runId`, and is the run being displayed (no other flow tab selected), both Abort affordances send `flow.abort` and then `flow.dismiss-summary { payload: { runId } }`. No server or bridge change is needed. Closed beats running: a snapshot or live event for a closed run never re-shows it.

## Risks / Trade-offs

- [Abort with another flow tab selected] → `flow.abort` only, with no dismiss, so a run the user is not looking at is never hidden.
- [The dismiss round trip fails (bridge down)] → the run stays visible until the user closes it again. pi did not get the abort either, so showing it is correct.
- [`flow_summary_*` carry no `runId`] → applied to the slot run with a matching name. pi-flows runs one flow at a time and emits the summary right after that run's `flow_complete`, so this is the run being summarised.
- [Snapshot frame shed on a saturated socket] → the event stays stored, and the orphan re-ask or a refresh recovers it.
- [Per-run states held per hook instance] → bounded by runs in the stream. Live detail strings are already capped at 4000 by the store.
- [pi-flows abort is run-agnostic (`flow:abort {}`)] → Abort dismisses only the slot run, which under D2 is the latest-started run, the one pi is executing. pi-flows runs one flow at a time.
- [Abort while pi is disconnected] → neither message reaches pi. The run keeps running and can reappear through a snapshot. That is correct, since it was never aborted.
- [Abort hides a run that pi fails to stop] → accepted, because closed beats running by user choice.
- [Orphan asks throttled by the shared 2 s limit] → bounded re-ask (D5) until the snapshot lands or the attempts run out. The server-start loop's first tick asks **every** live session, so a non-viewed session's bridge also stores a snapshot after a restart.
- [Snapshot build cost on the pi event loop] → it is debounced, scans backwards only to the run start, and folds one run.
- [Trimmed history in agent detail] → only for over-budget runs. Code-step logs are kept, and `historyTrimmed` records the trim.
- [pi `/reload` mid-run] → no snapshot until the next run starts (Non-Goal).
- [Two runs started in the same millisecond] → the first-seen order breaks the tie.

## Migration Plan

No data migration. Existing sessions reduce correctly on the next load. Runs aborted before this change have no `flow-run-close`, but they no longer win the slot, because the latest-started run does. Rollback means reverting the plugin files. No new persisted format.
