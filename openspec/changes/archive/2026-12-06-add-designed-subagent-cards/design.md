# Design: add-designed-subagent-cards

## Context

Three subagents-plugin surfaces render background subagent activity in chat. All use the thin `BackgroundAgentRow`.

| Surface | Claim | Today |
|---|---|---|
| `AgentControl` tool row | `tool-renderer` → `AgentControlRenderer` | rows from `details`; `messages` or no agent list → `PlainResult` `<pre>` (`packages/subagents-plugin/src/client/AgentControlRenderer.tsx:132-137`, `:264`) |
| `subagents:run` entry | `custom-entry-renderer` → `SubagentRunCard` | one row; JSON-parse failure or unknown status → `Plain` (`SubagentEntryCards.tsx:142-154`) |
| `subagents:mail` message | `custom-entry-renderer` → `SubagentMailCard` | per-line regex parse; zero events → `Plain` (`SubagentEntryCards.tsx:35`, `:112-113`) |

Defects:

- **D-a. One-line results.** `viewOfSubagent` sets `latest` to `firstLine(result)` (`BackgroundAgentRow.tsx:102-110`); the cards render only that line.
- **D-b. Mail drops lines.**
  - The producer cuts each outcome to `OUTCOME_SUMMARY_CHARS = 500` (`pi-dashboard-subagents/extensions/orchestration.ts:36`, `:162`, `:231`).
  - `render()` interpolates the summary, newlines kept, after `: `, then appends indented hints `  → continue it: AgentControl(…)` / `  → reply now: AgentControl(…)` (`orchestration.ts:550-580`).
  - `OUTCOME_RE` matches per line (`SubagentEntryCards.tsx:35`), so summary lines 2..n are lost.
- **D-c. Not inspectable / wrong state.**
  - A run or mail row resolves its agent through `findSubagent` (map key, then `backgroundId`, `SubagentEntryCards.tsx:67-74`). When that misses (agent not in plugin state), `eventView` builds `{ title }` (`:77`) and the row has no Open and nothing more to show.
  - `AgentControlRenderer` falls back to `{ title: id, state: "stopped" }` for an unresolved id (`AgentControlRenderer.tsx:222`) and resolves by `displayName === id || type === id` (`:147`), which can pick the wrong agent.
- **D-d. Identity and stats dropped.** `customEntryProjector.ts:19-20` keeps `id, agentId, run, cwd, status` and a capped `result`; type, task, turns, tokens and duration are under the dropped `details`.
- **D-e. `messages` is plain `<pre>`.**

Transport constraints:

- **The server caps strings.** The store caps every string in event `data` at `DEFAULT_MAX_STRING_SIZE = 4 000` as head + `…[N chars hidden]…` + tail (`packages/server/src/persistence/memory-event-store.ts:655`, `:738-762`, `:1063-1072`). It replaces arrays over 20 items with `"[array truncated]"` (`:797-806`). The client projector only ever sees this capped data.
- **The full entry is available on demand.** The `custom-entry-renderer` slot passes `entryId`, `onToggle`, `payload`, `payloadError` and `payloadLoading` (`packages/shared/src/dashboard-plugin/slot-props.ts:85-103`). The container fetches the full entry from the session JSONL on first expand (`packages/client/src/components/chat/CustomEntryRow.tsx:67-83`; route `packages/server/src/routes/session-routes.ts:338-347`). `message_end` rows (mail) have no `entryId`, so they get no payload.
- **The detail page reads plugin state only.** `SubagentDetailClaim.tsx:38`; "Subagent not found in this session." at `SubagentDetailView.tsx:195`. It shows the agent record's latest run.
- **Where `backgroundId` comes from.** It is written only by question/answer frames (`sessionEventReducer.ts:224-250`) and by AgentControl snapshot identity (`toolRowFinalizer.ts`, `applySnapshotIdentity`). Background `Agent` results carry `details.id` but no `agentId` (`agent.ts:1851-1856`); `subagent_created` / `subagent_started` carry no `bg-` id (`events.ts:337-362`).
- **Custom bodies are cut on the client.** They are cut to the last 200 lines and tail-sliced at `CUSTOM_BODY_MAX_CHARS = 64 000` (`packages/client/src/lib/chat/event-reducer.ts:1168`, `:1192-1196`, `:2306-2310`).
- **One main-spec rule targets chat rows.** `background-subagent-display` "Background subagent rows SHALL keep the subagent row content" (one latest line, no `bg-` id, no run badge) currently also governs chat cards, which use `BackgroundAgentRow`.

## Goals / Non-Goals

**Goals**
- One roster-row grammar across the three surfaces.
- Whole outcome on demand.
- A finished run is inspectable from its card even when its agent is not loaded.
- Open only when it can show the right agent.
- Mail keeps whole summaries.
- Identity and stats on run entries.

**Non-Goals**
- No core, shell, protocol, host-API or producer change. One server change, security-only (D9, owner decision 2026-12-05): the owner gate on the custom-entry payload route.
- No bg-id → agentId index. That needs a core seam routing `custom_entry` to the plugin slice (`event-reducer.ts:2489`; plugin `eventTypes` is `subagent_*`, `packages/subagents-plugin/package.json:50`) or a producer `bg-` id on `subagents:created`. Follow-ups.
- No recovery of bytes cut upstream: the producer's 500-char mail summary, the server's 4 000-char string cap on mail and `AgentControl` text, or arrays over 20 replaced by the store.
- No change to row order, the 5-row running cap, the scoped summary, Stop all running, queued counting or the collapsed label.
- No change to run revival (`subagent-multi-run-liveness`).

## Decisions

### D1. `RosterRow`: one row grammar, keeps the shipped layout rules

New `RosterRow` (plugin client).

Full row:
- avatar (type initials, tint by hash);
- title: `displayName`, else type, else the `bg-` id;
- mono `bg-` id;
- status pill (runtime `StatusPillView`);
- Open;
- task line;
- stats line (`run · turn · tokens · duration · worktree`, each only when known);
- live activity line while running;
- question callout (question text plain, question id mono) while asking;
- outcome block (D2).

Compact row (running rows): ONE line with avatar, title, id, pill, then `task · activity` truncated, and Open. This keeps "Running rows SHALL render on one line each" and still shows the task for unresolved progress rows.

Pill tables (from the mock):
- `BG_STATUS`: Running, Queued, Idle, Done, Failed, Asking, Stopped, Aborted, Unknown.
- `BG_RESULT`: Started, Queued, Answered, Stopped, Disposed, Already finished, Not started, Not pending, Not found, Not alive, Foreground, Ambiguous, Unknown.
- An unknown word → the Unknown pill with the raw word as its title.

`BackgroundAgentRow` stays for the composer dock. A MODIFIED `background-subagent-display` delta scopes its row-content rule to the dock.

### D2. Outcome: markdown, clamped, focus-safe

- Rendered through the host `markdownContent` UI primitive, as the Agent card (`AgentToolRenderer.tsx:243-248`) and detail page (`SubagentDetailView.tsx:262`) already do.
- Policy is `client-untrusted-content-sanitization`'s markdown requirement: sanitised markup, http(s) links and images allowed (owner decision, 2026-12-05); event handlers and `javascript:` never.
- Collapse at more than 6 lines or 420 chars:
  - the preview is the first 6 lines as plain text (pre-wrap, fade), with no link elements, readable by assistive technology;
  - a "Show full result" / "Show less" toggle with `aria-expanded` renders the markdown in place.
  - Rejected: `inert` on a clipped markdown block. It hides the whole preview from assistive technology.
- A failed outcome renders in a `--severity-error-*` callout.
- A text containing the store's `…[N chars hidden]…` marker shows "Cut in transit" under the outcome.

### D3. Run card: full entry from the payload seam

- The collapsed card renders from the projected body (D4).
- Every run card with an `entryId` offers "Show run details", independent of the outcome clamp and also on the plain-text fallback for an unparseable body (`custom-entry-rendering` keeps expand for an unparseable body with an id). It calls `onToggle`; the container fetches the entry on each collapsed→expanded transition (`CustomEntryRow.tsx:79-83`). The card keeps the last received payload in its own state and shows it while a refetch loads, because the host hook clears its payload before refetching (`packages/client/src/hooks/useCustomEntryPayload.ts:35-39`).
- While loading:
  - the clamped body outcome stays;
  - the toggle shows a busy state (`payloadLoading`).
- With `payload`:
  - the outcome is `payload.result` in full;
  - a "Run timeline" block lists `payload.details.entries` in the `messages` entry-list format (D7), with `entriesOmitted` stated when present.

  This is how a run is inspected when Open is disabled.
- `payloadError`: the stored result renders as plain text without markdown, with the note "Full entry unavailable". This is the `custom-entry-rendering` "degrade to the stored body" rule.
- No `entryId`: no "Show run details" (`custom-entry-rendering`: no expand affordance without an id).
- "Full result" means the persisted `result` field. The producer bounds it before persisting (`agent.ts:682-738`); only transport cuts are recoverable here.
- A miss is normal for an unflushed, off-branch or non-resident session file (`session-routes.ts:339-355`).
- Mail has no `entryId`, so no payload: mail outcomes are the ≤500-char summaries.

### D4. Run projector: scalar identity + stats

`customEntryProjector.ts` keeps:
- `id`, `agentId`, `run`, `cwd`, `status` (strings / numbers only);
- `result` (string);
- from `details`: `subagentType`, `description`, `modelName`, `tokens` (strings, each cut to 256 chars) and `turnCount`, `durationMs` (finite numbers).

Non-scalar or wrong-typed values are omitted. The 4 000-char `result` cap stays (the server cap is the same).

The body stays a few lines of JSON, far below every display ceiling. Old entries without these fields render with what they have.

### D5. Open: one resolution rule, fail closed

Candidates in plugin state for a row:
- A: the subagent whose id is the row's `agentId`;
- B: subagents whose `backgroundId` equals the row's `bg-` id, deduplicated by canonical id;
- C: a map key equal to the row id.

Rules (exhaustive):
- Row with an `agentId`: Open is enabled iff A exists and B ⊆ {A}. A missing or conflicting explicit id never falls through to B or C.
- Row without an `agentId`: enabled iff B has exactly one member; if B is empty, iff C resolves.
- A and B both non-empty and different, or B with more than one member → Open disabled (conflict).
- The `displayName` / type match is removed.
- Enabled Open is the existing router `Link` to `/session/<enc sessionId>/subagent/<enc agentId>`, same tab, no reload (`BackgroundAgentRow.tsx:225-232`; `subagent-popout-view`).
- Disabled Open: title "Not loaded in this view". The row still renders in full; for runs, the D3 timeline is the inspection path.
- Rejected:
  - always linking (dead "not found" page after reload);
  - a description-match heuristic (wrong agent).

### D6. Mail parser: whole summaries, anchored producer hints

Line-based, anchored, linear time:
- Event lines start at column 0: `⏸ <bg-id> is BLOCKED …` / `✓|■|✗ <bg-id> <word> (run N…): <text>`.
- Outcome text = the event line's text plus following lines, until:
  - the next event line;
  - a producer hint line (`^  → (continue it|reply now): AgentControl\(`);
  - a line starting `answer all at once: AgentControl(`;
  - the end of the body.
- Question:
  - text starts after `  <qid>: "` on the line after `⏸`;
  - it ends at the line whose trimmed end is `"` before the reply hint, else at the reply hint;
  - an unterminated question renders the collected text with "(partial)".
- Lines before the first event are header (dropped). Trailing blank lines are trimmed.
- Best effort, documented:
  - model text that reproduces a column-0 event line or the exact producer hint prefix is read as framing, the same limit as today;
  - rows created from text resolve Open only through D5, never a guess.
- The server caps the whole mail `content` string at 4 000 chars (head + marker + tail), and the reducer keeps the last 200 lines (`«N earlier lines hidden»`). Either marker anywhere in the body shows the card note "Part of this update was cut in transit". Events after a cut still parse.
- Each mail row shows the run number and worktree from its event line. Live stats show only when the resolved agent's current run equals the event's run.
- A long summary collapses locally with no payload request; mail rows have no `entryId`.

### D7. `AgentControl` card

- Header:
  - verb chip with icon, scope, elapsed time (kept);
  - the shipped scoped per-state summary above 3 agents (kept).

  No registry-wide counts strip: `details.counts` is not the call's scope.
- Budget bar while a `wait` blocks and `startedAt` is known:
  - elapsed of the effective timeout (`timeout_s`, default 300, at most 600);
  - static under `prefers-reduced-motion`;
  - absent without `startedAt`.
- Rows:
  - `wait` / `list`: one row per agent; order, cap, queued counting, Stop all unchanged.
  - Scope match: a call-scope id matches a result agent when it equals, or is a prefix of exactly one of, the result agents' `id` / `agentId` values, deduplicated by canonical agent. This mirrors the producer lookup over both id kinds (`background.ts:305-316`).
  - Ordering, the 5-row cap and queued counting apply to `wait` / `list` only.
  - Stop all counts and stops only running rows whose agent resolves (D5). Unresolved running rows are not stoppable (`AgentControlRenderer.tsx:306-311` already filters to rows with an agent id).
  - `steer` / `reply` / `cancel`: one row per `details.results` entry, keyed by `id`, `question_id` and its index in `results`, with a result pill. Not filtered by scope.
- Authority:
  - A finished row's state, group, outcome and stats come from this call's snapshot (`details.agents` record, mail `entries`) when present.
  - Live session state supplies blocking-wait activity, Open resolution, and missing fields only when its run equals the snapshot's run.
  - So a replayed run-1 result never shows run-2 activity.
- `messages` (keyed on `toolInput.action === "messages"`):
  1. error result → error callout;
  2. non-empty `details.entries` array → mono entry list, header "entries <from>–<from+n-1> of <total>" plus status, error entries in the error tone;
  3. empty array, `total` 0 → "No entries";
  4. empty array, `total` > 0 → "No entries in this range";
  5. otherwise → the plain result text, with a note "Entries not available here" and Open per D5.
- Errors: error callout; reason `managed_child` adds "Managed by another plugin; use its view."
- Footer on a finished `wait`: `timedOut`, `interrupted`, `nothingToWait`, `clampedTimeoutS`.
- Dispatch precedence:
  1. error;
  2. `messages` action;
  3. `results` array;
  4. `agents` array;
  5. `progress` array (blocking → progress-line rows; not blocking → Unknown rows, as the ended-wait rule);
  6. otherwise plain text.

  A list replaced by the store's `"[array truncated]"` string (over 20 items) renders the result text with the note "Too many agents to list here". The producer text still lists the agents. The main scenario "22 running agents" is re-pointed to this fallback; the cap scenario uses 12 agents.

### D9. Owner gate on the custom-entry payload route (server, security)

- `GET /api/sessions/:sessionId/entry/:entryId` (`packages/server/src/routes/session-routes.ts:347`) runs only `networkGuard`.
- Its sibling `/api/session-change` (`:316-334`) adds `gateHttpSession(reply, active(), principalOf(request), session.principalOwner)` after the session lookup.
- The same call is added to the entry route, in the same place, before any file read. A refused caller gets the sibling's `404 session not found`.
- One server test pins refusal and owner success.
- Without this, D3 would widen a cross-owner read of durable custom entries.

### D8. Mock is a visual reference; tests are the acceptance

- Mock `2026-11-25-agent-control-cards` frames 1–3 (accepted 2026-11-30) and 4–6 show look and states.
- They do not implement filtering, the cap, Stop all or D5 resolution.
- Behaviour is accepted by the L1 tests folded from `test-plan.md`.

## Risks / Trade-offs

- **Model-authored markdown in chat** → same primitive and policy as the Agent card. Tests pin `onerror` stripping and inert `javascript:` links. Remote images can load (owner decision).
- **Disabled Open when aliases are missing** → full row; runs keep the D3 timeline path; follow-up seams named.
- **The payload fetch costs one request per expand** (the host hook refetches on every expand) → the card keeps the last payload visible, so there is no blanking; requests stay user-initiated.
- **Existing scenario "22 running agents"** depends on `details.agents` surviving the store's 20-item array cap. With the default store it degrades to plain text (D7 dispatch). Recorded; not changed here.
- **Mail framing spoofing** → unchanged from today, documented; Open never guesses.

## Migration / Compatibility / Rollback

- Plugin client change plus one server route gate. No persisted data or protocol change.
- The gate only narrows access: an owner's own reads are unchanged.
- Old run entries render without stats; the payload still gives the full result.
- Producer ≤0.8.1 blocking waits keep progress-line rows.
- Rollback:
  - bundled: revert and rebuild the client;
  - runtime-installed: reinstall the previous package version, then re-trust its client hash as a local operator. Automatic re-pin covers dashboard updates only (`plugin-runtime-client-loading`).
