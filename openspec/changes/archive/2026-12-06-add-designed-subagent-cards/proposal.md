# Proposal

## Why

Background subagent cards in chat do not let the user follow what a subagent did:

- **Results are cut to one line.**
  - `BackgroundAgentRow` shows `latest`, the first line of the result.
  - A 40-line code review reads as "Review complete. I read the full diff scope…" and cannot be expanded in place.
- **`subagents:mail` drops text.**
  - The producer writes each outcome summary (up to 500 characters, newlines kept) after `: ` on the event line.
  - `SubagentMailCard` parses line by line, so every summary line after the first is discarded.
- **Rows cannot be inspected, or show the wrong state.**
  - A run or mail row whose agent is not in plugin state (after a reload, or outside the loaded history) has no Open and no way to see what the run did.
  - An unresolved `AgentControl` id renders as a bare `stopped` row whatever its real state.
- **Long results are cut before they reach the card.** The server caps every stored string at 4 000 characters (`DEFAULT_MAX_STRING_SIZE`), so even a projected run entry carries only the head and tail of a long result.
- **Identity and stats are gone.** The `subagents:run` projector drops `details` wholesale: subagent type, task, turns, tokens and duration.
- **`AgentControl` `messages` is a plain `<pre>`.**

A richer card was designed and accepted on 2026-11-30 (`add-agent-control-renderer`, mock `2026-11-25-agent-control-cards`). It was dropped at ship time because `background-subagent-ux` had already shipped the thinner row renderer. That proposal kept the mock "as a reference for a future, re-planned card". This is that change.

## What Changes

The subagents plugin adopts the accepted card grammar for its three chat surfaces. Plugin-side, plus one security-only server fix (owner decision 2026-12-05). No core reducer, shell, protocol, host-API or producer change.

- **One roster row** for `AgentControl`, `subagents:run` and `subagents:mail`:
  - type or display name, mono `bg-` id;
  - status pill;
  - task, stats line (run, turn, tokens, duration, worktree);
  - live activity while running;
  - question callout with its question id.
- **Full outcome in place.**
  - The outcome renders through the host `markdownContent` primitive, under the same untrusted-content policy as the Agent card and detail page.
  - A long outcome starts as a 6-line plain-text preview with "Show full result".
  - Failed outcomes render in an error callout.
  - Mail shows each event's whole summary (up to 500 characters, multi-line). Model-addressed hint lines are still dropped.
- **Run cards load the full entry on demand.**
  - Every run card with an entry id offers "Show run details". It uses the existing `custom-entry-renderer` payload seam (`onToggle` → `payload`, read from the session JSONL by `entryId`).
  - It shows the full persisted `result` and a "Run timeline" of the persisted entries, so a run is inspectable even when its agent is not loaded.
- **Owner gate on the payload route.** `GET /api/sessions/:sessionId/entry/:entryId` gets the same `gateHttpSession` owner check as its sibling `/api/session-change`. Today it applies only `networkGuard`.
- **One Open rule.**
  - Open is enabled when the row's agent is in session state: by `agentId`, else by the background id the plugin already keeps.
  - Otherwise Open is disabled with "Not loaded in this view", and the row still renders in full.
  - The `displayName` / type fallback that can pick the wrong agent is removed.
- **`AgentControl` card per the accepted mock.** Changes:
  - verb header with icon, keeping the elapsed time;
  - live-wait budget bar;
  - result pills for `steer` / `reply` / `cancel`, one row per result;
  - `messages` as an entry list with defined empty / range / error states;
  - error and `managed_child` callouts;
  - footer for timed out / interrupted / nothing to wait / clamped.

  Kept as shipped: ordering, the one-line running rows, the 5-row cap, the scoped summary, Stop all running and the queued count.
- **Run projector keeps identity and stats.**
  - Adds the scalar fields `subagentType`, `description`, `turnCount`, `tokens`, `durationMs`, `modelName`; still drops the timeline.
  - The body stays small; the full result comes from the payload.
- Mock: `mockups/2026-11-25-agent-control-cards` (in this change):
  - frames 1–3: accepted `AgentControl`;
  - frames 4–6: run and mail cards.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-control-rendering`:
  - the card grammar;
  - unresolved ids keep their real state;
  - running rows stay one line under the new row;
  - outcome, Open and messages rules (ADDED).
- `subagent-chat-entries`:
  - mail keeps whole summaries, renders outcomes as markdown and resolves Open;
  - run shows identity, stats and the expandable outcome.
- `plugin-runtime-client-loading`: the projected `subagents:run` body keeps the identity/stat scalar fields.
- `custom-entry-rendering`: ADDED "The custom-entry payload route is owner-gated".
- `background-subagent-display`: the row-content rule (one latest line, no `bg-` id, no run badge) is scoped to the composer dock; chat cards follow `agent-control-rendering` / `subagent-chat-entries`.

## Impact

- `packages/server/src/routes/session-routes.ts`: the owner gate on the entry route, with a server test.
- `packages/subagents-plugin/src/client/`:
  - `AgentControlRenderer.tsx`, `SubagentEntryCards.tsx`, `customEntryProjector.ts`, `i18n.ts`;
  - a new shared roster row module. `BackgroundAgentRow.tsx` stays for the composer dock.
- Existing host seams only:
  - `markdownContent` UI primitive;
  - runtime `StatusPillView`;
  - `startedAt` / `expandWhenComplete` from `add-agent-control-renderer`;
  - the `custom-entry-renderer` lazy payload (`entryId`, `onToggle`, `payload`, `payloadError`, `payloadLoading`).
- Untrusted input:
  - Outcomes are model-authored and render through the same sanitised markdown primitive as the Agent card. Sanitised markup, http(s) links and images are permitted by `client-untrusted-content-sanitization`; event handlers and `javascript:` URLs are not.
  - Question text, ids and headers stay plain text.
  - Mail parsing stays anchored, linear time.
  - The Open href is built only from a resolved agent id, path-encoded.
- Compatibility:
  - Entries persisted or projected before this change render with the fields they carry.
  - Producer ≤0.8.1 blocking waits keep the progress-line rows.
- Rollback:
  - The plugin is a bundled workspace package and a runtime-installable `pi-package`. Revert the commit and rebuild the bundled client.
  - A runtime-installed copy is rolled back by reinstalling the previous package version, then re-trusting its client hash as a local operator. Automatic re-pin covers dashboard *updates* only.
  - No persisted data changes.
- Sibling: `subagent-multi-run-liveness` (row revival for run N+1, state only). Both touch plugin client code; land in either order.

## Discipline Skills

- `security-hardening`: model-authored markdown in chat cards; untrusted mail parsing; Open href construction; the owner gate on the payload route.
- `doubt-driven-review`: the Open resolution must never open a different agent than the row names.
- `review-code`: non-trivial change across several plugin client modules, before commit.
