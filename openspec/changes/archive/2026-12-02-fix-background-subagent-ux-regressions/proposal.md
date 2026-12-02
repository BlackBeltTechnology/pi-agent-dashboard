# Proposal: fix-background-subagent-ux-regressions

## Why

`background-subagent-ux` (#1235) shipped three visible regressions in live use. This hotfix fixes the first and the third; the second is out of scope (see What Changes):

- While an `AgentControl wait` is still blocking, the row for every agent it waits on shows **stopped**, even though the agents are still running. The wait's progress names agents only by their `bg-` id. The client cannot match that id to an agent until the agent asks a question or the registry is refreshed, and an id it cannot match renders as stopped.
- Most `subagents:run` chat entries render as a **raw JSON dump** instead of a row. The producer writes the whole run transcript into the entry. The display body keeps only its last 200 lines or 64,000 characters, which cuts off `id`, `status` and `result`, so the run card cannot parse it. In one real session, 27 of 39 run entries were affected.

- When several background agents run in parallel, their AgentControl rows **swap places constantly**. Running rows were ordered by newest frame first, and parallel agents stream frames milliseconds apart, so every frame reordered the list.

The archived change's folder was also merged back in as an active change, so `openspec list` lists `background-subagent-ux` again.

## What Changes

- **Spawn identity snapshot (bridge).** When a background `subagents:created` frame arrives for an agent whose `bg-` id the bridge has not linked yet, the bridge publishes one `kind: "quiet"` registry snapshot just after that frame has been forwarded (one macrotask later, so the client row exists first). The producer registers the agent before it emits the frame, so the snapshot carries the link and the client stores the `bg-` id on the row. This happens at most once per agent.
- **Wait progress rows (AgentControl renderer).** While a wait blocks (its row status is running), an id that no row matches takes its status, type and task from the producer's progress text (`bg-x: running (type — task) …`). An id that is not in the text, or that has an unknown status word, renders as running. A progress row is never rendered as stopped or completed by default. Queued agents in the text are counted, not shown as rows (same as the existing queued rule).
- **Stable row order (AgentControl renderer).** A row moves only when its group changes: a state change (running → asking, asking → running, running → finished) or the final result listing the agent as finished. Within a group, rows keep the order the result lists them: spawn order for wait, list and cancel-all; otherwise the call's `ids` or `replies` order. Frames, entries and elapsed-time ticks never reorder.
- **Out of scope: the `subagents:run` raw JSON dump.** The run entry's display body is built by core and its head is cut off before the plugin card sees it. Fixing that needs either a core change or a new generic core hook. Subagent behaviour must not be added to core; the planned `externalize-flows-and-subagents` change decouples subagents from core and owns this fix. Nothing in this hotfix touches core.
- **Housekeeping.** Remove the stale `openspec/changes/background-subagent-ux/` folder. The archived copy at `openspec/changes/archive/2026-11-30-background-subagent-ux/` stays.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `agent-control-rendering`: wait-progress ids that no row matches resolve from the progress text, and never render as stopped. Rows reorder only on a state change, never on a frame.
- `subagent-liveness-reconcile`: a background spawn triggers one registry snapshot that links the `bg-` id to the agent; the quiet-poll cap is restated as a cap on quiet-row queries, with the question and spawn triggers exempt.

## Impact

- `packages/subagents-plugin/src/bridge/index.ts`: the `subagents:created` handler queries the registry.
- `packages/subagents-plugin/src/client/AgentControlRenderer.tsx`: `buildControlModel(input, details, map, text?, blocking?)`.
- **Plugin-only.** Every code change lives in `packages/subagents-plugin`. No core package (`extension`, `server`, `shared`, `client`, `dashboard-plugin-runtime`) and no other plugin changes. No protocol or producer change; the producer (`pi-dashboard-subagents` 0.8.x) is used as is.
- Tests: subagents-plugin only (`AgentControlRenderer`, `quiet-reconcile`).

## Discipline Skills

- `systematic-debugging`: regression root-caused from live session data before the fix.
- `doubt-driven-review`: the spawn-link query adds a registry query path in the bridge.
- `security-hardening`: the progress-line parse reads untrusted tool text (anchored, linear-time regex, rendered as text nodes only).
