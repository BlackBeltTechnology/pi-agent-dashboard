# Proposal: fix-background-subagent-ux-regressions

## Why

`background-subagent-ux` (#1235) shipped two visible regressions in live use:

- While an `AgentControl wait` is still blocking, the row for every agent it waits on shows **stopped**, even though the agents are still running. The wait's progress names agents only by their `bg-` id. The client cannot match that id to an agent until the agent asks a question or the registry is refreshed, and an id it cannot match renders as stopped.
- Most `subagents:run` chat entries render as a **raw JSON dump** instead of a row. The producer writes the whole run transcript into the entry. The display body keeps only its last 200 lines or 64,000 characters, which cuts off `id`, `status` and `result`, so the run card cannot parse it. In one real session, 27 of 39 run entries were affected at the time of analysis; with the fix, all 45 run entries in that session render as rows with their result line.

The archived change's folder was also merged back in as an active change, so `openspec list` lists `background-subagent-ux` again.

## What Changes

- **Spawn identity snapshot (bridge).** When a background `subagents:created` frame arrives for an agent whose `bg-` id the bridge has not linked yet, the bridge publishes one `kind: "quiet"` registry snapshot just after that frame has been forwarded (one macrotask later, so the client row exists first). The producer registers the agent before it emits the frame, so the snapshot carries the link and the client stores the `bg-` id on the row. This happens at most once per agent.
- **Wait progress rows (AgentControl renderer).** While a wait blocks (its row status is running), an id that no row matches takes its status, type and task from the producer's progress text (`bg-x: running (type — task) …`). An id that is not in the text, or that has an unknown status word, renders as running. A progress row is never rendered as stopped or completed by default. Queued agents in the text are counted, not shown as rows (same as the existing queued rule).
- **Over-cap object payloads stay parseable (core client).** A custom-entry payload that is a JSON object too large for the display ceiling (200 lines or 64,000 characters) keeps every top-level key. The compact form is used first when it alone fits; otherwise top-level values are replaced with an `«elided N chars»` string, largest first, until the body fits, so the body stays valid JSON and medium-length values (a run's `result`) survive when eliding the transcript is enough. Run cards and the generic key/value fallback can then read it. Arrays, strings and projections that still do not fit keep today's last-200-lines form.
- **Run card with a full transcript renders as a row.** This follows from the payload change; it is stated as a scenario.
- **Housekeeping.** Remove the stale `openspec/changes/background-subagent-ux/` folder. The archived copy at `openspec/changes/archive/2026-11-30-background-subagent-ux/` stays.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `agent-control-rendering`: wait-progress ids that no row matches resolve from the progress text, and never render as stopped.
- `subagent-liveness-reconcile`: a background spawn triggers one registry snapshot that links the `bg-` id to the agent; the quiet-poll cap is restated as a cap on quiet-row queries, with the question and spawn triggers exempt.
- `custom-entry-rendering`: an over-cap object payload becomes a parseable object with elided values instead of a raw tail.
- `subagent-chat-entries`: a `subagents:run` entry carrying a full transcript still renders as one row.

## Impact

- `packages/subagents-plugin/src/bridge/index.ts`: the `subagents:created` handler queries the registry.
- `packages/subagents-plugin/src/client/AgentControlRenderer.tsx`: `buildControlModel(input, details, map, text?)`.
- `packages/client/src/lib/chat/event-reducer.ts`: `extractCustomEntryBody` projects over-cap objects. This changes the body every `custom-entry-renderer` claim receives for large object payloads; small payloads are unchanged. Audit of all 11 `custom-entry-renderer` claims: `web-access-plugin` already treats an array that became a string as partial; agent-teams claims and `subagents:mail` parse text, not objects; the blackhole `OmEntryCard` record count gets a guard (no count when a value is elided).
- No protocol, server or producer change. The producer (`pi-dashboard-subagents` 0.8.x) is used as is.
- `packages/blackhole-plugin/src/client/OmEntryCard.tsx`: `countRecords` returns no count for a body with an elided value.
- Tests: subagents-plugin (`AgentControlRenderer`, `quiet-reconcile`, `SubagentEntryCards`), client (`event-reducer.custom-entries`) and blackhole (`OmEntryCard`).

## Discipline Skills

- `systematic-debugging`: regression root-caused from live session data before the fix.
- `doubt-driven-review`: the custom-entry body projection changes a core contract that every custom-entry plugin sees.
- `security-hardening`: the progress-line parse reads untrusted tool text (anchored, linear-time regex, text nodes only) and the projection transforms untrusted payloads (inside the existing never-throw path).
