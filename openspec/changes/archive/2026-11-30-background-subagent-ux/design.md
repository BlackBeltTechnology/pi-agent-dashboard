# Design

## Context

Background subagents come from the external producer `pi-dashboard-subagents` (0.8.x, read-only for this change). The producer:

- runs an agent again when it is steered (run N+1 on the same agent);
- parks a finished agent `idle`;
- can block on a question (`asking`);
- pushes a `subagents:mail` message into the parent chat when no `AgentControl wait` is active;
- appends a `subagents:run` entry at every run end.

The dashboard side lives entirely in `packages/subagents-plugin/` (archive `2026-11-27-move-subagents-to-plugin`).

Current code facts this design builds on:

- **Terminal guard.** `subagent_started` on a terminal row returns the state unchanged unless `healedBy ∈ REVIVABLE_HEALS` (`packages/subagents-plugin/src/client/sessionEventReducer.ts:114`, `:143`).
  - `subagent_entry` and `subagent_delta` have no terminal guard (`sessionEventReducer.ts` `entryFrame` ~163-188, `deltaFrame` ~195-208).
  - So run 2's entries append to the row while its status stays `completed` and the live block is ignored by `SubagentDetailView`, which shows no live entry once complete (`packages/subagents-plugin/src/client/SubagentDetailView.tsx:226-229`).
  - The approved mock's frame "Bug repro" feeds these frames through the real reducer.
- **Forwarded channels.** The bridge forwards only `subagents:created|started|completed|failed` (lifecycle, `latest` per `id`), `entry|delta` (stream per `agentId`) and the plugin's own `registry_snapshot` (`packages/subagents-plugin/src/bridge/index.ts:46-56`).
  - The producer also emits `subagents:idle|question|answer|steer|disposed|mail|wait` (producer `extensions/hooks.ts:39-47`).
- **Reconcile.** `subagents:list` runs on bridge-ready, plus one retry (`bridge/index.ts` `publishRegistry` ~143, ~163-176). There is no periodic call.
  - The producer's list row carries `id` (`bg-…`), `agentId`, `status` (incl. `idle`), `run`, `asking?`, `ageMs` (producer `background-tools.ts` ~58-72).
- **Ids.** Client state is keyed by `agentId`, dual-indexed under `agentSessionId` (`packages/subagents-plugin/src/subagent-types.ts:245-254`). It stores no `bg-…` id.
- **AgentControl result.** The tool returns `details` alongside its text (producer `agent-control.ts:187-196`).
  - For `wait`, that is `{entries[{seq,id,kind,question_id?,outcome?,text,run}], agents[statusOf…], counts, timedOut?}` (`agent-control.ts:187-196`).
  - While blocking it sends progress `{progress: ids[], counts}` (`agent-control.ts:130`).
  - The plugin claims `tool-renderer` only for `Agent` (`packages/subagents-plugin/package.json:82-90`).
- **Chat entries.**
  - `subagents:mail` is `pi.sendMessage({customType, content, display: true, details: {seqs}})`; the per-agent data is only in `content` (producer `orchestration.ts:262-270`, text format `render()` `:483-516`).
  - `subagents:run` is `pi.appendEntry` with `{id, agentId, run, cwd?, status, result, details?}` (`orchestration.ts:281-289`).
  - Both render through the generic `CustomEntryCard` today (`packages/client/src/components/chat/CustomEntryRow.tsx:88-92`); the only `custom-entry-renderer` claim is web-search's (`packages/web-access-plugin/package.json:43-45`).
- **Dock.** Background rows show `type · N steps`, elapsed, Stop and Open (`mdiOpenInNew` → `/session/:sid/subagent/:aid`) (`packages/subagents-plugin/src/client/SubagentDockGroup.tsx:95-149`).
  - The whole lane body is one scroll container `max-h-[200px] overflow-auto` (`packages/client/src/components/chat/ComposerDock.tsx:92`, `:201`, `:252`).
- **Detail views.**
  - The chat card's Open opens `<Dialog size="lg" flush>` with an `h-[70vh]` `SubagentDetailView mode="popout"` (`packages/subagents-plugin/src/client/AgentToolRenderer.tsx:374-389`).
  - The dock opens the `shell-overlay-route` page `SubagentPopoutClaim` → `SubagentPopoutPage` (`packages/subagents-plugin/package.json:72-80`, `SubagentPopoutPage.tsx:120-150`).

## Goals / Non-Goals

**Goals:**

- An agent waiting for an answer shows as asking.
- Ghost rows heal without a reload.
- AgentControl results, mail and run entries render as rows.
- Every Open reaches one full-screen page.

**Non-Goals:**

- No steered-run revive (follow-up `subagent-multi-run-liveness`, D1).
- No producer change.
- No core (`packages/client`, `shared`, `dashboard-plugin-runtime`) change unless a decision below names it.
- No run dividers or event chips on the detail page, and no run counter; the page stays as it is.
- No forwarding of the producer's `idle`, `disposed`, `steer`, `mail` or `wait` events as session frames.
- No all-sessions agents panel.
- No reply UI for questions. Answering stays with the model through `AgentControl reply`.
- No change to the foreground `Agent` card except its Open target.

## Decisions

### D1. Steered runs: out of scope (follow-up `subagent-multi-run-liveness`)

A steered run N+1 of a background agent still shows today's behaviour: the row stays terminal and run N+1's live text is dropped (`sessionEventReducer.ts:143`). Three review cycles showed that a correct revive needs more than a reducer rule:

- **Failed runs continue too.** A failed background run is also parked idle and can be steered (producer `agent.ts:2575-2576`, `background.ts:226-248`).
- **The plugin server is not order-aware.** `server/session-end-heal.ts`, `replay-carry.ts` and `store-policy.ts` treat any terminal frame as final, so a revived run would not be healed at session end, carried across a replay gap, or pinned from trimming.
- **Other end paths can arrive out of order.** End frames deferred under a saturated socket (`server/delivery-policy.ts`) and snapshot verdicts can land after the next run's `started`.

The follow-up change owns an order-aware design across the reducer and the plugin server. This change keeps the row components ready for it: elapsed time is read as `runStartedAt ?? startedAt`.

### D2. Forward `question` and `answer` only, as ordered streams

The producer's run-state events carry the **`bg-` id in `id`** and the agent id in `agentId` (`orchestration.ts:352,368`). Two of them are forwarded, with `delivery: "stream", key: "agentId"`. Streams keep every frame in order, so a quick question → answer pair never collapses.

| Channel | Forwarded as | Effect on the row (resolved by `data.agentId`) |
|---|---|---|
| `subagents:question` `{id, agentId, question_id, run}` | `subagent_question` | `asking = {questionId}`; the row stays live; `backgroundId = data.id` |
| `subagents:answer` | `subagent_answer` | clears `asking`; `backgroundId = data.id` |

- Every terminal outcome (`completed`, `failed`, stopped, any heal) also clears `asking`, so a stale question never pins a finished row. A `question` that arrives for a row already terminal (stream frames can land after a `latest` terminal frame) is ignored.
- The map is dual-indexed (`agentId` and `agentSessionId`, `subagent-types.ts:245-254`). Arms write through `setSubagentState`, and enumerations de-duplicate by `id`.
- **Not forwarded:**
  - `idle`: the bridge-ready snapshot already maps it (the follow-up may forward it).
  - `disposed`: the producer never emits `started` for a disposed agent. A live row whose agent was disposed without a terminal frame is caught by the quiet reconcile (D3).
  - `steer`: read locally by the bridge (D3).
  - `mail` and `wait`.

  Not forwarding `disposed` keeps the plugin server's terminal-frame sets (`server/replay-carry.ts:25`, `store-policy.ts:142,175`, `session-end-heal.ts:34,39`, `delivery-policy.ts:48,72`) unchanged.

**Question text.** It is not on the `question` frame. It comes from:

- the snapshot (D3);
- AgentControl `wait` details: `entries[kind: "question"].text`, and `agents[].asking` (producer `agent-control.ts:187-196`, `background-tools.ts:88-104`).

### D3. Quiet-row reconcile (listed statuses only); snapshot carries `bg-` id + question

**`publishRegistry` is synchronous.** It emits `subagents:list` and reads `query.out` right after (`bridge/index.ts:142-160`), so there is no in-flight state to manage.

**Quiet tracking in the bridge entry.**

- The bridge entry keeps `lastSeen` per background agent it knows is live and not asking (an asking agent waits silently for its answer). It is fed by bus subscriptions to:
  - `subagents:created|started|completed|failed` (already watched for the late-producer retry, `bridge/index.ts:163-176`);
  - `subagents:entry|delta`, so a streaming agent is never quiet;
  - `subagents:question|answer`.
- Each snapshot answer seeds `lastSeen = takenAt` for every live entry it lists and drops the rest. After an extension reload, the bridge-ready snapshot repopulates the map.

**Timer and cadence.**

- One 15 s interval runs only while the map holds a live agent. It is `unref`'d.
- The handle is stored per event bus (a process-global `WeakMap` keyed by the bus) together with a generation number; a subagent's in-process child session has its own bus, so its bridge never supersedes the parent's. A re-initialized bridge entry (extension reload) increments the generation and clears the previous instance's interval before it creates its own, so intervals never multiply. The bridge has no teardown hook (`bridge/index.ts:120-176`), so the bus handlers of a superseded instance stay subscribed; each handler checks the generation and does nothing when stale.
- When any agent has `now - lastSeen ≥ 30 s`, the bridge runs `publishRegistry` with `kind: "quiet"` (same `scope: "registry"` slot). Each answer resets the clock of every agent it lists, so a silent agent costs at most one query per 30 s per session.

**A quiet snapshot never ends a row by absence.**

- The bridge-ready snapshot keeps today's rules, including `untracked` for absent background rows and the "empty list is still sent" rule.
- A `kind: "quiet"` snapshot applies only the statuses it **lists**: completed, failed, stopped, or idle (heal), to live rows. `onRegistrySnapshot` (`toolRowFinalizer.ts:491-517`) gains a `kind` branch that skips its absent-agent `untracked` verdict for quiet snapshots, so an empty or partial answer during a producer reload cannot fail live rows.
- **Steer ghost signal.** A `subagents:steer` observed with `result` `not_alive` / `not_started` for an agent the map holds live triggers one quiet reconcile.

**Snapshot entries.**

- Entries become `{agentId, id, status, asking?: {questionId, question?}}`.
- The producer's list row has `asking?: string`, an ask line `⏸asking q3 "…" (12s) → AgentControl(reply …)`, with the question cut at 120 chars (producer `background-tools.ts:66-67`, `:164-170`).
- The bridge parses the question id from the leading `⏸asking <qid>`, and the question from the first `"` to the last `" (`. That tolerates quotes inside the question. It drops the `→ …` hint.
- If only the id parses, `asking` carries no text. If nothing parses, `asking` is still set with no id, so the row still shows as asking.

**Observability.** Each quiet reconcile logs one debug line `{sessionId, quietAgents, answered}` through the plugin bridge logger.

### D4. One background row component

`BackgroundAgentRow` (plugin) renders `ComposerDockRow` and one latest line.

| State | Icon | Meta | Latest line |
|---|---|---|---|
| running | `mdiTrayArrowDown` | elapsed | live tail (truncated) |
| asking | `mdiHelpCircleOutline`, warning colour | "asking" | the question, warning colour |
| finished (`completed`, incl. the idle heal) | `mdiCheck`, success colour | duration | first line of the result |
| stopped | `mdiStopCircleOutline` | "stopped" | none |
| queued | clock (existing queued icon) | `pending` / `#N in queue` (existing) | none |
| failed | `mdiAlertCircleOutline`, error colour | "failed" | the error line |

- **Actions:** Stop only while live and `stoppable`. Open has no new-window icon and stays disabled while queued (`subagent-queue-state`).
- **Dock contents.** The Processes lane keeps listing only queued and live rows. Finished rows leave it, as today; the tick, stop and failed rows appear in the AgentControl result and the chat entries.
- **Used by:** the dock's background group, the AgentControl renderer and both chat-entry renderers. A `oneLine` prop drops the latest line.
- **Pinning, scoped to the background group.**
  - The group renders asking rows first, wrapped in `position: sticky; top: 0` with the lane background.
  - The lane body is one grid scroll container (`ComposerDock.tsx:92`, used at `:201`, `:252`), and a sticky child holds only while its group's box is in view. So the guarantee is "pinned at the top of the background group", not "above every group". That is enough because the background group is the long one.
  - A core "pinned rows above the lane scroll" seam stays out of scope.
- **Foreground rows** keep today's content (`type · N steps`).

### D5. AgentControl `tool-renderer` claim

- **Claim.** The plugin claims `tool-renderer` for `toolName: "AgentControl"` (actions per producer `agent-control.ts:46-47`).
- **Agent list per action.**

  | Action | Agents shown |
  |---|---|
  | `wait` | `details.agents`, scoped to `toolInput.ids` / `toolInput.id` when given |
  | `wait` progress | `details.progress` ids |
  | `list` | `details` rows |
  | `steer`, `reply`, `cancel` | `details.results[].id` |

  - `details.agents[]` (`statusOf`) carries both the `bg-` id and the `agentId` (producer `background-tools.ts:88-104`). The renderer builds its id map from that first.
  - `results[].id` and `toolInput.ids` may be `bg-` ids or names (`agent-control.ts:297,303`). They resolve through that map, then through the client's `backgroundId`, then through an `agentId` or name match.
  - An unresolved id renders a minimal row with that id as its title and the result text.
- **Fallback (inside the plugin component).** A claim's `shouldRender` is a per-session manifest predicate, not a per-row decline (`packages/dashboard-plugin-runtime/src/slot-registry.ts:100-111`). So the AgentControl component renders the tool's text result as plain preformatted text when `details` has no recognisable agent list. The `messages` action always takes that path.
- **Row data.** Name, task and live latest line come from plugin state, so a running row stays live after the tool returned. `details` fields fill what state lacks.
- **Order:** asking, finished in this result, running with the most recent frame first (the row's last frame time), older finished. Queued agents are not rows; the header summary counts them (`2 queued`). The same applies to the event cards.
- **Cap.** Running rows render `oneLine`. Above 5 running, the list shows "N more running · Show all"; Show all expands in place. Asking rows are never hidden.
- **Header:** `AgentControl <action> <scope> <elapsed>`, plus a per-state summary when there are more than 3 agents.
- **Stop all running.** It shows when 2 or more listed agents are running. It confirms inline ("Stop N running? Stop all / Cancel"), then calls the existing per-agent `requestSubagentStop` for each, with the existing per-row stop feedback.

### D6. Chat-entry claims for `subagents:mail` and `subagents:run`

Two `custom-entry-renderer` claims are added to the plugin `package.json`. Claims receive `body = msg.content` verbatim (`CustomEntryRow.tsx:100-108`).

**`subagents:mail`: parse the producer's line format.** Patterns (producer `orchestration.ts:483-516`):

- `⏸ <bg-id> is BLOCKED …` + `<qid>: "<question>"` → asking row.
- `✓|■|✗ <bg-id> <outcome> (run N…): <text>` → done, stopped or failed row.
- `→ …` hint lines and the "answer all at once" line are dropped; they are addressed to the model.

Rendering rules:

- The header reads "Background subagent updates · N events".
- Ids resolve through the `backgroundId` map; an unresolved id shows the `bg-` id as the title.
- If no line parses, the component renders the body as plain preformatted text in the same card chrome (no core fallback seam exists per row; see D5). The event count is the number of parsed events.

**Untrusted input.** The body is producer- and model-influenced text.

- It is parsed with anchored line regexes only and rendered as React text nodes: no markdown, no HTML, no links built from it.
- The body is already capped as a whole at row creation (`CUSTOM_BODY_MAX_CHARS`, tail-keeping, `packages/client/src/lib/chat/event-reducer.ts:1168-1175`).
- Each rendered line is visually truncated (CSS) with the full text in `title`.

**`subagents:run`.**

- `body` is the JSON of the entry data (`extractCustomEntryBody`, `event-reducer.ts:1177-1199`). The claim parses it and renders one `BackgroundAgentRow` for `{agentId, status, result}`.
- `status` may be absent (producer `orchestration.ts:287`, `status: record.result?.status`): with a result it renders as finished; without one, it renders the plain-text fallback.
- A body that fails to parse, for example because the row-creation cap truncated it (`event-reducer.ts:1217-1234`), renders the same plain-text fallback.

### D7. One full-screen page for every Open; rename "popout"

- **Chat card Open.** `AgentToolRenderer`'s Open navigates to `/session/:sessionId/subagent/:agentId` with the shell router (the same target as the dock). The `Dialog` and its `detailOpen` state are removed.
- **Inspector telemetry.** `inspectorOpen` (`AgentToolRenderer.tsx:401`) is reduced to the inline expand.
- **Renames (identifiers and spec wording only; route path and claim slot unchanged):**
  - `SubagentPopoutPage` → `SubagentDetailPage`
  - `SubagentPopoutClaim` → `SubagentDetailClaim` (`package.json` `shell-overlay-route` component name follows)
  - `SubagentDetailMode "popout"` → `"page"`
  - `canPopout` / `onOpenPopout` → `canOpenDetail` / `onOpenDetail`
  - i18n `agentPopout` → `agentOpenDetail` (value "Open")
- **Exports.** `client/index.tsx` exports the new names, plus the old names as `@deprecated` aliases for one release (the package is published). `SubagentDetailMode` keeps accepting `"popout"` as a deprecated alias of `"page"`, so `SubagentDetailView` still accepts every prop it accepted before (`shared-timeline-view`).
- **Files outside the plugin source that the rename touches:**
  - the generated `packages/client/src/generated/plugin-registry.tsx` and its `PLUGIN_REGISTRY_HASH`, regenerated by `scripts/generate-plugin-registry.mjs` (a generated core file, no hand edit);
  - `packages/dashboard-plugin-runtime/src/__tests__/shell-overlay-route-match.test.tsx`;
  - the plugin's tests (`SubagentPopoutPage.test.tsx` and others);
  - `packages/subagents-plugin/README.md`, `scripts/settings-kit-baseline.json`, `packages/kb/eval/golden.markdown-intent.json`.
- **Specs that name the old identifiers get MODIFIED deltas:**
  - `agent-tool-rendering` ("Subagent detail opens in a dialog from the card", renamed);
  - `subagents-plugin-state` (claim name);
  - `url-routing` (the import ban names the new components);
  - `subagent-popout-view` (registration and chrome wording).

  The capability path `subagent-popout-view` itself is kept; capability ids are durable.

## Risks / Trade-offs

- **Replay parity.** Stored question/answer frames replay in order through the same arms, so live and replay reach the same asking state.
- **Mail parsing drift.** If the producer's text format changes, the plain-text fallback renders; a unit test pins the 0.8.x format.
- **Sticky pinning.** Scoped to the background group (D4).
- **Reconcile load.** At most one `subagents:list` per 30 s per session, only while a background agent is live and quiet, and never ending rows by absence.
- **Shared snapshot slot.** Quiet and init snapshots share the `scope: "registry"` slot. While the socket is down, a newer quiet snapshot can replace an unsent init one, which loses that init's absence verdicts. The lost cases are healed by the next quiet reconcile's listed statuses, or by the next bridge init.
- **Deprecated aliases.** The old export names stay one release, then are removed in a follow-up.

## Migration Plan

- There is no data migration.
- Stored streams replay through the new reducer arms. Old streams have no `idle` / `question` frames and render as before.
- The renames are internal to the plugin.
- Rollback is reverting the plugin package.

## Open Questions

None. The mock decisions were settled with the user: rows not cards for background agents, only the named agents, no panel, no dialog, real page.
