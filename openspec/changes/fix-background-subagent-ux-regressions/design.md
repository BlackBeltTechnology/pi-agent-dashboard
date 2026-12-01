# Design: fix-background-subagent-ux-regressions

## Context

See proposal.md (Why). The code facts below were checked against `develop` and producer `pi-dashboard-subagents` 0.8.1.

- **Wait progress carries ids only.** The producer's blocking-wait update is `details: { progress: recs.map((r) => r.id), counts }`. The status for each id appears only in the text, one `progressLine` per record: `${id}: ${status} (${type} — ${description}) … run N turn N …` (producer `extensions/agent-control.ts:126-131`, `extensions/background-tools.ts:216-231`).
- **The client learns `bg-` ids late.** `PluginSubagentState.backgroundId` is set only by question/answer frames (`packages/subagents-plugin/src/client/sessionEventReducer.ts:235`, `:249`) and by registry snapshots (`packages/subagents-plugin/src/client/toolRowFinalizer.ts` `applySnapshotIdentity`). Lifecycle frames carry no `bg-` id (producer `extensions/events.ts:328-342`). The Agent tool's early result has `details.id` but no `agentId`.
- **The renderer fell back to stopped.** In `buildControlModel`, an id with no record and no matching subagent rendered `{ title: id, state: "stopped" }` (`packages/subagents-plugin/src/client/AgentControlRenderer.tsx`, unresolved branch).
- **The producer registers before it emits.** The background spawn's `onAgentId` calls `registry.create({ agentId, … })` (producer `extensions/agent.ts:1633-1640`). `onAgentId` runs "synchronously … before `subagents:created`" (`agent.ts:1735`, `:1826`). So a `subagents:list` query made from inside the created handler already sees the record with its `bg-` id.
- **There is a precedent for refreshing on a frame.** A question frame already triggers `publishRegistry("quiet")` (`packages/subagents-plugin/src/bridge/index.ts`, `subagents:question` handler).

## Goals / Non-Goals

**Goals:** no running agent shown as finished during a wait; no producer or protocol change; every code change inside `packages/subagents-plugin`.

**Non-Goals:** any core change (subagent behaviour never goes into core); the `subagents:run` raw JSON dump, which needs core or a new core hook and is owned by `externalize-flows-and-subagents`; changing how the producer formats progress or run entries; spawn-row duration and status semantics (the ✓ <1s shown for a background spawn); the card shown when the background limit refuses a spawn.

## Decisions

### D1. Link `bg-` ids at spawn through a quiet snapshot (bridge)

The background `subagents:created` handler schedules `publishRegistry("quiet")` with `setTimeout(0)` (unref'd, generation-checked), once per agent. It is skipped when `agentOfBg` already maps to the agent, and the `linkQueried` set prevents a second query for the same agent.

- *Why deferred:* on first activation the plugin's handler is registered in `activate` before `declare()`, and the forwarder subscribes the channel only when it processes the declaration (`packages/extension/src/plugin-event-forward-registry.ts:202`). Bus listeners run in registration order and the forwarder sends synchronously when connected (`plugin-event-forward-registry.ts:206-218`). A synchronous query would therefore put the snapshot on the wire BEFORE `subagent_created`, and the client drops an identity for a row it has not created yet (`packages/subagents-plugin/src/client/toolRowFinalizer.ts` `applySnapshotIdentity`, `if (!sub) return state`). The pi event bus is a synchronous `EventEmitter`, so one macrotask later the created frame has already been forwarded. After an extension reload the old forwarder subscription comes first; the deferral is harmless there.
- A row still in `created` state renders as queued and is counted until its `started` frame arrives (`BackgroundAgentRow.tsx` `viewOfSubagent`). That is correct for a queued spawn; a running spawn's `started` follows at once.

- *Why a quiet snapshot:* the client already applies the `bg-` id from snapshot entries, and `kind: "quiet"` never ends rows it does not list. That gives a safe channel with no new protocol frame.
- *Alternatives considered:*
  - Stamp the id from the Agent tool's result. Rejected: the result carries no `agentId`, and the row-to-subagent link cannot be recovered from it.
  - Add `backgroundId` to the producer's `AgentDetails`. Rejected for this hotfix: it is a change in another repo and needs a release.
  - Coalesce the queries per tick. Rejected: the in-process query is cheap. A fan-out of N spawns costs N `subagents:list` emits, each of which re-seeds the quiet clocks (same as the question precedent).

### D2. Read wait progress from the tool text (renderer)

`buildControlModel(input, details, map, text?, blocking?)` parses the `result` text lines, but only when `blocking` (the row's `status` slot prop is `running`; `packages/shared/src/dashboard-plugin/slot-props.ts:317-326`). A wait that ended without final details (abort, `session_ended` or `turn_settled` heal keep the partial `{ progress }` details with a terminal status; `packages/client/src/lib/chat/event-reducer.ts` heal paths) keeps today's minimal unresolved row, so an ended call never shows agents as running forever. It with an anchored regex (`^(bg-[\w-]+): (\w+)(?: \(([^()]*)\))?`, linear time). This happens only for progress results, i.e. when neither `agents` nor `results` is present. The parsed lines act as status records. An id without a line becomes `{ status: "running" }`, and so does a line whose status word is not a known producer status (`queued`, `running`, `completed`, `idle`, `stopped`, `error`, `aborted`); otherwise `stateOfRecord`'s default would show it as stopped. Records then go through the existing `stateOfRecord`, so a `queued` line is counted, not shown.

- *Why running as the default:* a blocking wait with no `ids` watches only live agents. With explicit `ids`, the record is resolved by D1 or by the text line. Running is the only state a progress id cannot be wrong about while the wait still blocks; in the rare case an agent finished between the throttled frames, the final wait result corrects it.
- *Alternative considered:* a new "unknown" row state. Rejected: it adds a state to `BackgroundAgentRow` for a case D1 and the text already cover.

### D2b. Reorder only on a state change

`orderRows` ranked running rows by `lastFrameAt` (newest first; `AgentControlRenderer.tsx` `orderRows`). `lastFrameAt` advances on every lifecycle, entry and delta frame (`packages/subagents-plugin/src/client/sessionEventReducer.ts` `stamp`). With agents streaming in parallel, the newest frame alternates every few milliseconds, so the rows swapped on every render.

- *Trigger:* the reorder trigger is a change of an agent's state group (asking, finished in this result, running, older finished). Within a group the sort keeps the producer's list order (`registry.list()` is creation order; with explicit `ids` the progress keeps the call's order). The sort is stable on the original index, so the same input gives the same order on every render.
- *Alternatives considered:*
  - Sort by start time. Rejected: queued agents start late, and progress results carry no start time for unresolved ids. The producer order already is spawn order.
  - Debounce the newest-frame sort, e.g. reorder at most every few seconds. Rejected: rows still jump, only less often, and "most recently active" is not a stable signal for parallel work.
- The `RUNNING_CAP` of 5 now shows the first 5 by spawn order. The set no longer churns as frames arrive.

### D3. No core change; the run-entry dump is deferred

The `subagents:run` body is produced by core (`extractCustomEntryBody` + the 200-line display cut) before the plugin card sees it, and the fields the card needs are the ones cut off. Every fix found needs core: change the core body builder, or add a generic core hook so the plugin can own its entry (store policy ownership by `customType`). A plugin-only fallback (the card fetching the full entry from the expand endpoint) costs one request per affected row on history load. Subagent behaviour must not enter core, and `externalize-flows-and-subagents` decouples subagents from core, so this hotfix does not touch it. That change owns the fix.

### D4. Remove the stale change folder

`openspec/changes/background-subagent-ux/` was re-added by the plan commit `c5462d426`, which merged after the feature merge `7dc2ac908`. It is deleted; the archived copy is the source of truth.

## Risks / Trade-offs

- [Spawn fan-out issues one registry query per background spawn] → in-process; once per agent; quiet snapshots never end unlisted rows. The spawn query is outside the 30-second quiet-poll budget, like the question and failed-steer triggers.
- [Each spawn snapshot re-seeds quiet tracking] → it resets `lastSeen` for listed live agents and drops unlisted ones until their next frame (`bridge/index.ts` `publishRegistry`). It also applies any final status it lists, so a lost end heals sooner, not later.
- [Offline buffer reorders a queued spawn's frames] → while disconnected, the lifecycle slot is `latest`; a later `started` replaces `created` and gets a newer sequence than the spawn snapshot (`packages/extension/src/stream-forward-buffer.ts`), so the snapshot may drain first and its identity is dropped. Heals on the next snapshot; the renderer's progress-text fallback shows the agent running meanwhile.
- [Offline buffer keeps only the newest registry snapshot] → a spawn's quiet snapshot can replace an unsent `init` snapshot (slot keyed `scope: "registry"`), losing the init's end-by-absence healing for rows from before a reload. The quiet timer and question trigger already allow this; spawns make it more frequent. Accepted for the hotfix; the next init or quiet snapshot still applies listed statuses.
- [Producer changes the `progressLine` format] → anything unparsed falls back to running, never to a finished state. Covered by a test.

## Migration Plan

No migration. The client build and server restart pick up D2 (plugin client bundle); `npm run reload` picks up D1 (plugin bridge) in sessions. Run the reload only once running background agents have finished, because a reload can stop them. Rollback = revert the commit.
