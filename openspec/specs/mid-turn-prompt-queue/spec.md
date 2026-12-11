# Mid-turn Prompt Queue

## Purpose

Surface per-session pending-prompt state typed while the agent is mid-turn. Users compose steering and follow-up prompts during streaming; pi's native queues hold them, the bridge mirrors state via shadow queues, the server caches the snapshot from `queue_update` events, and the client renders the `PromptQueuePanel` above the chat input. Steering drains incrementally at `turn_end` boundaries; follow-up drains after `agent_settled` (bridge buffer, one entry per settle) or inside the run (pi-native queue) — both per-entry by user `message_start` matcher.

## Requirements

### Requirement: Protocol `send_prompt` messages carry optional delivery field

`SendPromptToExtensionMessage` and `SendPromptToBrowserMessage` SHALL include an optional `delivery?: "steer" | "followUp"` field. When absent, the receiver SHALL treat the message as `delivery: "followUp"`. The server SHALL pass `delivery` through transparently from browser → bridge without inspection or modification.

#### Scenario: delivery field survives server pass-through
- **WHEN** a browser sends `send_prompt { sessionId: "S", text: "hi", delivery: "steer" }`
- **THEN** the server SHALL forward `send_prompt { type: "send_prompt", sessionId: "S", text: "hi", delivery: "steer" }` to the bridge

#### Scenario: Absent delivery field is preserved as absent
- **WHEN** a browser sends `send_prompt { sessionId: "S", text: "hi" }` without `delivery`
- **THEN** the server SHALL forward without `delivery`
- **AND** the bridge SHALL treat as followUp

### Requirement: Server caches per-session queue state from `queue_update` events

The server SHALL maintain a per-session `pendingQueues: { steering: SteerEntryView[]; followUp: FollowUpEntryView[] }` field inside `SessionUiState`, where `FollowUpEntryView = { text: string; imageCount: number }` and `SteerEntryView = { id: string; text: string; imageCount: number }`. The field SHALL be updated whenever a `queue_update` ExtensionToServerMessage arrives from a bridge for that session. The server SHALL include `pendingQueues` in every `session_updated` broadcast and in the initial-state replay sent on browser subscribe.

The server SHALL forward `steering` and `followUp` entries verbatim and SHALL NOT inspect, rewrite, or validate their fields; a bridge older than this change sends `steering` as plain strings, which the server forwards unchanged. Image bytes SHALL NOT appear in either array.

This replaces the prior `queue.pending: PendingPrompt[]` cache, which was sourced from the deleted `queue_state` event.

#### Scenario: queue_update populates the cache
- **WHEN** a bridge sends `queue_update { sessionId: "S", steering: [{ id: "1", text: "a", imageCount: 0 }], followUp: [{ text: "c", imageCount: 0 }] }`
- **THEN** the server SHALL set `SessionUiState[S].pendingQueues` to exactly that `steering` and `followUp`
- **AND** the server SHALL broadcast `session_updated` with the new value to subscribers

#### Scenario: Image-bearing entry round-trips its count
- **WHEN** a bridge sends `queue_update { sessionId: "S", steering: [{ id: "2", text: "see", imageCount: 2 }], followUp: [{ text: "describe", imageCount: 2 }] }`
- **THEN** the broadcast SHALL carry `imageCount: 2` on both entries unmodified
- **AND** no image `data` field SHALL be present anywhere in the broadcast payload

#### Scenario: Empty arrays clear the cache slot
- **WHEN** a bridge sends `queue_update { sessionId: "S", steering: [], followUp: [] }`
- **THEN** the server SHALL set `SessionUiState[S].pendingQueues = { steering: [], followUp: [] }`
- **AND** the server SHALL broadcast `session_updated`

#### Scenario: Reconnect replays the cached state
- **WHEN** a browser subscribes to session "S" whose `pendingQueues` is non-empty
- **THEN** the initial-state snapshot SHALL include the current `pendingQueues` value
- **AND** the client SHALL render chips for both arrays without waiting for a fresh `queue_update`

### Requirement: Client sends steer by default, followUp on modifier key

The command input SHALL send with the delivery the Steer/Queue control selects (default `delivery: "steer"`) when the user presses Enter on a desktop (fine-pointer) device, and `delivery: "followUp"` when the user presses Alt+Enter (or Option+Enter on macOS) on any device. On a touch (coarse-pointer) device an unmodified Enter inserts a newline (capability `composer-enter-key`), and Cmd/Ctrl+Enter or the Send button sends with the delivery the Steer/Queue control selects. The send button click SHALL send with the delivery the Steer/Queue control selects, which defaults to `delivery: "steer"`; this includes the Send button shown beside Stop while the agent works. This mirrors pi's TUI keyboard contract where Enter = steer and Alt+Enter = followUp.

The `PendingPrompt` in the client-side `SessionState` SHALL carry the `delivery` field so the optimistic chip can distinguish steering from follow-up visually.

#### Scenario: Enter sends steer
- **GIVEN** a fine-pointer device and the Steer/Queue control is `Steer`
- **WHEN** the user types text and presses Enter
- **THEN** the client SHALL send `send_prompt { delivery: "steer", text, ... }`

#### Scenario: Enter on a touch device does not send
- **GIVEN** a coarse-pointer device
- **WHEN** the user types text and presses Enter
- **THEN** a newline SHALL be inserted and no `send_prompt` SHALL be sent

#### Scenario: Alt+Enter sends followUp
- **WHEN** the user types text and presses Alt+Enter
- **THEN** the client SHALL send `send_prompt { delivery: "followUp", text, ... }`

#### Scenario: Send button defaults to steer
- **GIVEN** the Steer/Queue control is at its default `Steer`
- **WHEN** the user clicks the send button
- **THEN** the client SHALL send `send_prompt { delivery: "steer", text, ... }`

#### Scenario: Optimistic chip shows delivery label
- **WHEN** `pendingPrompt.delivery === "steer"` and the chip is visible
- **THEN** the chip SHALL display a label indicating "steering" (or equivalent visual distinction)
- **WHEN** `pendingPrompt.delivery === "followUp"` and the chip is visible
- **THEN** the chip SHALL display a label indicating "follow-up"

### Requirement: Command input handles Alt+Enter distinct from Enter
The `CommandInput` component SHALL listen for `AltGraph + Enter` AND `Alt + Enter` key combinations, treating both as the follow-up send gesture on every device. On a desktop (fine-pointer) device the existing unmodified `Enter` handler SHALL remain unchanged: it sends with the delivery the Steer/Queue control selects. On a touch (coarse-pointer) device (see capability `composer-enter-key`), an unmodified Enter SHALL insert a newline, and Cmd/Ctrl+Enter SHALL send with the delivery the Steer/Queue control selects. Shift+Enter SHALL continue to insert a newline (existing behavior, unchanged).

#### Scenario: Alt+Enter sends followUp
- **WHEN** the user presses Alt+Enter (or Option+Enter on macOS) in the command input with text
- **THEN** the `onSend` callback SHALL be invoked with `delivery: "followUp"`

#### Scenario: Shift+Enter inserts newline (unchanged)
- **WHEN** the user presses Shift+Enter in the command input
- **THEN** a newline character SHALL be inserted and the cursor SHALL advance to the next line
- **AND** no send action SHALL fire

#### Scenario: Unmodified Enter inserts a newline on a touch device
- **GIVEN** a coarse-pointer device
- **WHEN** the user presses Enter in the command input with text
- **THEN** a newline SHALL be inserted and `onSend` SHALL NOT be invoked

#### Scenario: Ctrl+Enter sends per the Steer/Queue control on a touch device
- **GIVEN** a coarse-pointer device and the Steer/Queue control is `Steer`
- **WHEN** the user presses Ctrl+Enter (or Cmd+Enter on macOS) with text
- **THEN** the `onSend` callback SHALL be invoked with `delivery: "steer"`

### Requirement: Session card shows a count-only queue indicator

When a session's `queue.pending.length > 0`, the session card in the session list SHALL display a small queue indicator showing the total count. The indicator SHALL NOT show queue contents — it is an at-a-glance signal only. When the count is zero, no indicator SHALL be rendered.

#### Scenario: Indicator appears when queue non-empty
- **WHEN** `Session.queue.pending` has 3 entries for a session
- **THEN** that session's card SHALL display a queue indicator with the count `3`

#### Scenario: Indicator hidden when queue empty
- **WHEN** `Session.queue.pending` is `[]` for a session
- **THEN** no queue indicator SHALL be rendered on that session's card

### Requirement: Queue render cap keeps the LATEST entries visible

The queue panel SHALL render at most 5 chips inline. If `pending.length > 5`, the panel SHALL render an overflow affordance reading "+N earlier" (where N is the hidden count) on the LEFT, followed by the LATEST 5 chips on the right (in insertion order within the visible window). The just-typed entry is therefore always visible as the rightmost chip; older entries collapse into the overflow indicator. The "+N earlier" affordance is read-only in v1; clicking it has no required action and MAY be made expandable later without protocol change.

#### Scenario: Queue of 4 renders all 4 chips
- **WHEN** `pending.length === 4`
- **THEN** the panel SHALL render 4 chips and SHALL NOT render an overflow affordance

#### Scenario: Queue of 8 renders "+3 earlier" on the LEFT plus the latest 5 chips
- **WHEN** `pending.length === 8` with entries `[A, B, C, D, E, F, G, H]` (oldest first)
- **THEN** the panel SHALL render a single "+3 earlier" affordance followed by chips for `D, E, F, G, H` in that order
- **AND** the rightmost chip SHALL be `H` (the latest entry)

### Requirement: Client uses authoritative `pendingQueues`, no optimistic chip

The client SHALL NOT maintain an optimistic `pendingPrompt` slot when sending a prompt. Pending state SHALL be rendered exclusively from `state.pendingQueues`, populated via server-broadcast `queue_update` events.

`useSessionActions.handleSend` SHALL dispatch the `send_prompt` WS message and SHALL NOT mutate `state.pendingPrompt`. The `pendingPrompt` field and the `PendingPrompt` type SHALL be removed from `SessionState`.

#### Scenario: Send appears in panel only after queue_update
- **WHEN** the user sends a follow-up via Alt+Enter
- **THEN** no chip SHALL appear immediately
- **AND** when `queue_update` arrives with the new entry, the chip SHALL render

#### Scenario: No optimistic state to reconcile on bridge error
- **WHEN** the bridge fails to call `pi.sendUserMessage` (e.g., session ended mid-send)
- **THEN** no stale optimistic chip SHALL be visible
- **AND** the user retypes if they want to retry

### Requirement: Capture-before-send streaming gate prevents idle-message false-chip

Pi flips `isAgentStreaming` synchronously inside `pi.sendUserMessage` on an idle session (via `agent_start` emission to the extension runner). Therefore the bridge SHALL capture `wasStreaming = isAgentStreaming` **before** any routing decision, and SHALL only add to a bridge buffer when `wasStreaming === true`.

Call sites:

- `command-handler.ts` passthrough branch: capture before routing; streaming steer → steer buffer, streaming follow-up → follow-up buffer, idle → `sendUserMessageWithImages`.
- the bridge's `sessionPrompt` fallback (slash-route follow-up/steer): same pattern.
- the bridge's `edit_followup_entry` handler: same pattern.

The internal admission into either buffer SHALL also check `isAgentStreaming` as defense-in-depth.

#### Scenario: Initial idle send produces no chip
- **WHEN** the agent is idle (`isAgentStreaming === false`)
- **AND** the bridge receives `send_prompt { text: "hello", delivery: "steer" }`
- **AND** pi flips `isAgentStreaming` to `true` synchronously inside `pi.sendUserMessage` (via agent_start)
- **THEN** the bridge SHALL NOT add to the steer buffer
- **AND** the bridge SHALL NOT emit `queue_update` with a chip
- **AND** the message SHALL be processed by pi as a fresh turn

#### Scenario: Mid-stream steer produces a chip
- **WHEN** `isAgentStreaming === true` at the moment of `send_prompt {delivery:"steer"}`
- **THEN** the bridge SHALL add an entry to the steer buffer
- **AND** the bridge SHALL emit `queue_update` with the new entry

#### Scenario: Slash-route steer fallback buffers when streaming
- **WHEN** a slash-route `sessionPrompt` fallback delivers a steer while `isAgentStreaming === true`
- **THEN** the bridge SHALL add it to the steer buffer and SHALL NOT call `pi.sendUserMessage`

### Requirement: User abort preserves shadow queues and never clears pi's native queues

When the bridge's `abort` extension command is invoked (via a browser `abort { sessionId }` message routed through the server to pi), the bridge SHALL:

1. Latch the abort (`abortLatch.request(sessionId)`) BEFORE invoking `cachedCtx.abort()`, so a long provider backoff that outlives the 2 s persistent-abort scheduler still stops pi when it wakes to retry.
2. Invoke `cachedCtx.abort()`.
3. Call `retryTracker.noteAbort(sessionId)` (clears the in-flight attempt counter). The bridge SHALL NOT call `usageLimitOrderer.noteRetryEnd(sessionId)`; the orderer's `pending` flag MUST survive user-initiated abort so that pi's eventual terminal `agent_end` can still surface the real provider `errorMessage` via the orderer's `maybeSynthesize` path.

The bridge SHALL NOT reset the steer buffer or `bridgeFollowUp` on abort, and SHALL NOT emit a `queue_update` from the abort path. Held steers stay held (an aborted turn never hands steers to pi, see "Bridge hands held steers to pi at turn_end before pi drains") and follow the settle rule.

Because both buffers survive abort, their retained bytes also survive. The aggregate byte ceilings are unaffected: the accounted totals are derived from the live entries at each check.

The wrapper-abort SHALL run exactly ONCE on the initial `abort` command. Subsequent persistent-abort scheduler ticks (see `provider-retry-state` "Bridge persistent-abort scheduler closes retry race") SHALL invoke `cachedCtx.abort()` directly (raw), NOT the wrapper.

#### Scenario: Abort does not clear the follow-up buffer
- **WHEN** `bridgeFollowUp` holds two entries, one carrying images
- **AND** the bridge's `abort` extension command is invoked
- **THEN** the bridge SHALL invoke `cachedCtx.abort()`
- **AND** `bridgeFollowUp` SHALL still hold both entries with their images
- **AND** the bridge SHALL NOT emit `queue_update` from the abort path

#### Scenario: Abort does not clear held steers
- **WHEN** the steer buffer holds one held entry
- **AND** the bridge's `abort` extension command is invoked
- **THEN** the steer buffer SHALL still hold that entry

#### Scenario: Abort latches before invoking abort
- **WHEN** the user dispatches `abort`
- **THEN** `abortLatch.request(sessionId)` SHALL be called BEFORE `cachedCtx.abort()`
- **AND** `retryTracker.noteAbort(sessionId)` SHALL be called after
- **AND** the bridge SHALL NOT call `usageLimitOrderer.noteRetryEnd(sessionId)`

#### Scenario: Orderer pending survives user abort during retry
- **GIVEN** the orderer's `pending` flag is `true` for the session (retry chain in flight)
- **WHEN** the user dispatches `abort`
- **THEN** `usageLimitOrderer.hasPending(sessionId)` SHALL remain `true` after the wrapper completes
- **AND** when pi subsequently emits `agent_end` with `errorMessage` matching `USAGE_LIMIT_PATTERN`, the orderer's `maybeSynthesize` SHALL fire and forward the synthesized terminal `auto_retry_end{finalError}` carrying the real provider message

#### Scenario: Wrapper-abort runs once, persistent ticks run raw
- **WHEN** the user dispatches `abort` for a session with a non-empty buffer
- **THEN** the wrapper-abort body SHALL execute exactly once
- **AND** subsequent persistent-abort scheduler ticks within the 2 s window SHALL each invoke `cachedCtx.abort()` directly
- **AND** the persistent ticks SHALL NOT reset bridge shadows or emit `queue_update`

### Requirement: Follow-up send appends to the queue (v2 replace of v1 send-while-occupied semantics)

When the user presses Alt+Enter (or equivalent send-with-followup gesture), the client SHALL dispatch `send_prompt { delivery: "followUp", text, images? }`. The bridge SHALL append the new entry to `bridgeFollowUp[]` (never replace existing entries), carrying any `images` from the `send_prompt` message onto the entry. The client SHALL update `currentIndex` to point at the newly-appended entry ONLY once the append is observed in `pendingQueues.followUp` (a refused send appends nothing, so there is no entry at the new index).

A send is admitted only when it passes BOTH the entry-count cap and the aggregate byte ceiling. A refused send SHALL NOT be partially admitted: the bridge SHALL NOT strip images from an entry to make it fit.

#### Scenario: Send while buffer non-empty appends
- **WHEN** `pendingQueues.followUp` is `[{ text: "a", imageCount: 0 }, { text: "b", imageCount: 0 }]`
- **AND** the user types "c" + Alt+Enter
- **THEN** the bridge SHALL append `{ text: "c" }` to `bridgeFollowUp`
- **AND** the next `queue_update` SHALL show `followUp` texts `["a", "b", "c"]`
- **AND** the client SHALL set `currentIndex` to 2

#### Scenario: Send while buffer empty initializes
- **WHEN** `pendingQueues.followUp` is `[]`
- **AND** the user types "first" + Alt+Enter
- **THEN** the bridge SHALL set `bridgeFollowUp` to `[{ text: "first" }]`
- **AND** the next `queue_update` SHALL show `followUp` texts `["first"]`
- **AND** `currentIndex` SHALL be 0

#### Scenario: Image-bearing send carries its images onto the entry
- **WHEN** the agent is streaming
- **AND** the client dispatches `send_prompt { delivery: "followUp", text: "describe", images: [PNG, JPEG] }`
- **THEN** the bridge SHALL append `{ text: "describe", images: [PNG, JPEG] }` to `bridgeFollowUp`
- **AND** the next `queue_update` SHALL show that entry with `imageCount: 2`

#### Scenario: Soft cap on buffer depth refuses with visible feedback
- **WHEN** `bridgeFollowUp.length === 20` (soft cap)
- **AND** the user attempts to send another follow-up
- **THEN** the bridge SHALL reject the new entry
- **AND** `bridgeFollowUp` SHALL remain at length 20
- **AND** the bridge SHALL emit `command_feedback { command: "send_prompt", status: "error" }` naming the queue-depth limit
- **AND** the refusal SHALL NOT be silent (a bare log is insufficient)

### Requirement: Drained queued user message renders AFTER the preceding assistant message in chat

When a queued user message is drained at either boundary (steer by pi at `turn_end`; a dashboard follow-up by the bridge drain after `agent_settled`), the resulting user `message_start` event SHALL arrive on the wire AFTER the preceding assistant `message_end` event. The client reducer SHALL therefore append the drained user bubble to `state.messages[]` AFTER the assistant's final response, not before it.

This invariant applies to BOTH drain boundaries:

- **Steer drain** at `turn_end` (Enter while streaming)
- **Follow-up drain** after `agent_settled` (Alt+Enter while streaming): the bridge drain ships the entry from a `setTimeout(_, 0)` scheduled by its `agent_settled` handler, so the assistant `message_end` deferral (scheduled earlier) is already queued ahead of it. Follow-ups queued natively in pi (e.g. from the TUI) are drained by pi inside the run, before `agent_end`.

At the steer boundary pi emits four events synchronously back-to-back in this order:

1. `message_end` (assistant — the final response of the just-completed turn)
2. `turn_end` (the drain boundary)
3. `message_start` (user — the drained steer or follow-up text)
4. `message_end` (user — same text)

The bridge defers every `message_end` send via `setTimeout(0)` for entryId capture (per `fix-per-message-fork`). To preserve pi's emit order on the wire, the bridge SHALL also defer USER `message_start` sends via the same `setTimeout(0)` so they queue in the timer FIFO behind any pending `message_end` deferrals. The check is on `messageRef.role === "user"` — it does NOT discriminate by drain source (steer / follow-up / fresh send all funnel through the same code path).

The bridge SHALL NOT defer ASSISTANT `message_start` sends — `message_update` events fire synchronously and the reducer's `streamingTextFlushed` reset depends on the assistant `message_start` being processed first.

#### Scenario: Drained STEER appears below the assistant's final response
- **WHEN** the agent is mid-turn streaming `"weather report"`
- **AND** the user types `"asd"` and presses Enter (delivery=steer)
- **AND** the assistant finishes the current turn
- **AND** pi drains the steer at `turn_end`, delivering `"asd"` as a new user message
- **THEN** the wire order received by the client SHALL be: `turn_end`, `message_end` (assistant `"weather report"`), `message_start` (user `"asd"`), `message_end` (user `"asd"`)
- **AND** the client SHALL render `"weather report"` (assistant bubble) ABOVE `"asd"` (user bubble) in the chat

#### Scenario: Drained FOLLOW-UP appears below the assistant's final response
- **WHEN** the agent is mid-turn streaming `"weather report"`
- **AND** the user types `"asd"` and presses Alt+Enter (delivery=followUp)
- **AND** the assistant finishes the entire agent run
- **AND** pi emits `agent_end` and then `agent_settled`, and the bridge drain ships `"asd"` as a fresh turn
- **THEN** on the wire, `message_end` (assistant `"weather report"`) SHALL precede `message_start` (user `"asd"`), and `message_start` (user `"asd"`) SHALL follow `agent_settled`
- **AND** the client SHALL render `"weather report"` (assistant bubble) ABOVE `"asd"` (user bubble) in the chat

#### Scenario: Bridge defers USER message_start, sends ASSISTANT message_start sync
- **WHEN** the bridge handles a `message_start` event
- **AND** the message's `role` is `"user"`
- **THEN** the bridge SHALL queue the `connection.send` via `setTimeout(0)`
- **AND** the bridge SHALL keep `wrapAppendMessageForCtx` + `pendingNonces.set` synchronous (state mutations must run sync before the handler returns)
- **WHEN** the bridge handles a `message_start` event
- **AND** the message's `role` is `"assistant"`
- **THEN** the bridge SHALL call `connection.send` synchronously (so subsequent `message_update` events arrive after the reducer has processed `message_start` and reset `streamingTextFlushed`)

#### Scenario: Multiple drained entries preserve their pi emit order
- **WHEN** pi's steer queue contains `["a", "b"]` at the `turn_end` boundary
- **AND** pi drains both entries in order
- **THEN** the wire order SHALL be: assistant `message_end`, user `message_start "a"`, user `message_end "a"`, user `message_start "b"`, user `message_end "b"`
- **AND** the chat SHALL render the assistant message first, then `"a"`, then `"b"`

#### Scenario: Idle user send is unaffected by the deferral
- **WHEN** the user sends a prompt on an idle session
- **AND** no `message_end` is pending in the timer queue
- **THEN** the user `message_start` SHALL still be deferred via `setTimeout(0)` (uniform handling)
- **AND** the message SHALL appear in chat after exactly one macrotask delay (visually instant)

### Requirement: Per-entry follow-up mutation mutates ONLY the bridge buffer

The bridge SHALL accept the following browser-to-server messages and mutate `bridgeFollowUp` locally + emit `queue_update`. The bridge SHALL NOT call `pi.sendUserMessage`, `pi.clear*Queue`, or any other pi method as part of handling these messages:

- `edit_followup_entry { sessionId, index, text }` — replaces the TEXT of `bridgeFollowUp[index]` and SHALL preserve that entry's existing `images` unchanged. The message SHALL NOT carry an `images` field: under the count-only wire projection the client never holds the image bytes, so no producer could populate it.
- `remove_followup_entry { sessionId, index }` — splices `bridgeFollowUp[index]`, discarding its images.
- `promote_followup_entry { sessionId, index }` — moves `bridgeFollowUp[index]` to position 0 via splice + unshift, carrying its images with it. Silent no-op when `index <= 0`.
- `clear_followup_entries { sessionId, indices }` — splices selected entries (when `indices: number[]`, sorted descending to avoid index drift) OR empties the buffer (when `indices: "all"`), discarding their images.

There are exactly FOUR such handlers.

An `edit_followup_entry` whose replacement text would push the buffer past the aggregate byte ceiling SHALL be refused: the entry SHALL be left unchanged and the bridge SHALL emit `command_feedback { command: "edit_followup_entry", status: "error" }` naming the byte ceiling. Growth through the inline editor is an admission path like any other.

Out-of-range indices SHALL cause the handler to emit `command_feedback { command: <type>, status: "error", message: "Index out of range" }`. No partial mutation occurs.

#### Scenario: Edit mutates buffer only, never touches pi
- **WHEN** `bridgeFollowUp` is `[{ text: "alpha" }, { text: "beta" }, { text: "gamma" }]`
- **AND** the bridge receives `edit_followup_entry { index: 1, text: "BETA" }`
- **THEN** `bridgeFollowUp` texts SHALL become `["alpha", "BETA", "gamma"]`
- **AND** the bridge SHALL emit `queue_update` reflecting those texts
- **AND** the bridge SHALL NOT call `pi.sendUserMessage`, `pi.clearSteeringQueue`, `pi.clearFollowUpQueue`, or any other pi method

#### Scenario: Edit preserves the entry's images
- **WHEN** `bridgeFollowUp` is `[{ text: "describe", images: [PNG] }]`
- **AND** the bridge receives `edit_followup_entry { index: 0, text: "describe in detail" }`
- **THEN** `bridgeFollowUp[0]` SHALL be `{ text: "describe in detail", images: [PNG] }`
- **AND** the emitted `queue_update` SHALL still report `imageCount: 1` for that entry
- **AND** a subsequent drain SHALL deliver the PNG

#### Scenario: Remove splices a single entry
- **WHEN** `bridgeFollowUp` is `[{ text: "alpha" }, { text: "beta" }, { text: "gamma" }]`
- **AND** the bridge receives `remove_followup_entry { index: 0 }`
- **THEN** `bridgeFollowUp` texts SHALL become `["beta", "gamma"]`
- **AND** the bridge SHALL emit `queue_update`

#### Scenario: Promote moves entry to head
- **WHEN** `bridgeFollowUp` is `[{ text: "alpha" }, { text: "beta" }, { text: "gamma" }]`
- **AND** the bridge receives `promote_followup_entry { index: 2 }`
- **THEN** `bridgeFollowUp` texts SHALL become `["gamma", "alpha", "beta"]`
- **AND** the bridge SHALL emit `queue_update`

#### Scenario: Promote carries images with the moved entry
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }, { text: "b", images: [PNG] }]`
- **AND** the bridge receives `promote_followup_entry { index: 1 }`
- **THEN** `bridgeFollowUp[0]` SHALL be `{ text: "b", images: [PNG] }`
- **AND** the emitted `queue_update` SHALL report `imageCount: 1` at position 0 and `0` at position 1

#### Scenario: Promote on index 0 is a silent no-op
- **WHEN** `bridgeFollowUp` is `[{ text: "alpha" }, { text: "beta" }]`
- **AND** the bridge receives `promote_followup_entry { index: 0 }`
- **THEN** `bridgeFollowUp` SHALL remain unchanged
- **AND** the bridge SHALL NOT emit `queue_update`

#### Scenario: Clear all empties the buffer
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }, { text: "b" }, { text: "c" }]`
- **AND** the bridge receives `clear_followup_entries { indices: "all" }`
- **THEN** `bridgeFollowUp` SHALL become `[]`
- **AND** the bridge SHALL emit `queue_update { followUp: [] }`

#### Scenario: Clear specific indices splices selected entries
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }]`
- **AND** the bridge receives `clear_followup_entries { indices: [0, 2] }`
- **THEN** the bridge SHALL splice in descending order (2 first, then 0) to avoid index drift
- **AND** `bridgeFollowUp` texts SHALL become `["b", "d"]`
- **AND** the bridge SHALL emit `queue_update` exactly once

#### Scenario: Out-of-range index produces command_feedback error
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]`
- **AND** the bridge receives `edit_followup_entry { index: 5, text: "x" }`
- **THEN** the bridge SHALL NOT mutate `bridgeFollowUp`
- **AND** the bridge SHALL emit `command_feedback { command: "edit_followup_entry", status: "error", message: "Index out of range" }`
- **AND** the bridge SHALL NOT emit `queue_update`

#### Scenario: Edit that would breach the byte ceiling is refused
- **WHEN** the buffer holds entries totalling 31 MiB, one of which has the text "short"
- **AND** the bridge receives an `edit_followup_entry` replacing "short" with text large enough to push the total past 32 MiB
- **THEN** the entry SHALL remain unchanged
- **AND** the bridge SHALL emit `command_feedback { command: "edit_followup_entry", status: "error" }` naming the byte ceiling
- **AND** the bridge SHALL NOT emit `queue_update`

### Requirement: TUI compatibility — dashboard-buffered follow-up is invisible to TUI; symmetric

The dashboard's bridge SHALL hold dashboard-originated follow-up entries exclusively in `bridgeFollowUp`, never mirroring them into pi's `Agent.followUpQueue` until the drain loop ships them. Therefore:

1. TUI users SHALL NOT see dashboard-queued follow-ups in pi-TUI's footer widget (pi has no knowledge of the bridge buffer).
2. TUI users pressing `alt+up` (which calls `agent.clearAllQueues()`) SHALL clear pi's queues only; `bridgeFollowUp` SHALL remain untouched.
3. Dashboard users SHALL NOT see TUI-queued follow-ups in the dashboard `QueuePanel` (the shadow only tracks bridge-originated sends).
4. Both surfaces' messages SHALL still execute. Pi drains its own queue (TUI items) inside the run, continuing while it holds queued messages, before it settles; the bridge drain runs after `agent_settled` via the TUI-coexistence gate (`hasPendingMessages` returning false).

The bridge buffer is in-memory and SHALL NOT persist across bridge restart. On `/reload`, dashboard restart, or pi crash, `bridgeFollowUp` initializes empty; any pending dashboard-queued items are lost.

#### Scenario: Mixed TUI + dashboard queue — both drain in order
- **WHEN** TUI sends follow-up "look at logs" via `pi.sendUserMessage(_, {deliverAs:"followUp"})` (enters pi's queue)
- **AND** dashboard sends follow-up "run tests" (enters `bridgeFollowUp`)
- **AND** the agent finishes its current turn
- **THEN** pi SHALL drain its own queue first — "look at logs" runs as a continuation within the same run
- **AND** `agent_settled` fires once after that continuation
- **AND** `pi.hasPendingMessages()` now returns false; the bridge drain fires `pi.sendUserMessage("run tests")` for the dashboard item
- **AND** both messages execute in order: TUI item first, dashboard item second

#### Scenario: TUI alt+up does not clear dashboard buffer
- **WHEN** TUI has queued "X" in pi's queue
- **AND** dashboard has buffered "Y" in `bridgeFollowUp`
- **AND** the TUI user presses alt+up
- **THEN** `pi.Agent.followUpQueue` SHALL be cleared (text "X" returns to TUI editor)
- **AND** `bridgeFollowUp` SHALL remain `["Y"]`
- **AND** the dashboard `QueuePanel` SHALL continue showing "Y"

#### Scenario: Bridge restart loses bridgeFollowUp
- **WHEN** dashboard has buffered "important task" in `bridgeFollowUp`
- **AND** the bridge process restarts (e.g. `/reload`)
- **THEN** `bridgeFollowUp` SHALL initialize to `[]` on the new bridge instance
- **AND** "important task" SHALL be lost (user must re-type)
- **AND** the QueuePanel SHALL render nothing for that session until the user re-queues

### Requirement: Pi ExtensionAPI does not expose queue-mutation methods

The bridge SHALL NOT call `pi.clearSteeringQueue()`, `pi.clearFollowUpQueue()`, or `pi.clearAllQueues()` from any code path. These methods exist on the inner `pi-agent-core` Agent class but are NOT exposed on the ExtensionAPI handed to extensions (verified through pi-coding-agent 0.76.0 at `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts:1076-1099`).

If a future pi release adds these methods to the ExtensionAPI, a separate change MAY OPTIONALLY introduce them as an optimization (e.g. "explicit flush of TUI items before bridge drain"). The dashboard's correctness SHALL NOT depend on their availability; the bridge-owned model is correct without them.

#### Scenario: Codebase contains no `pi.clear*Queue` call expressions
- **WHEN** `grep -nE 'pi\.clearFollowUpQueue\(|pi\.clearSteeringQueue\(|pi\.clearAllQueues\(' packages/extension/src` runs
- **THEN** the output SHALL contain zero call expressions (only comment markers that reference the deletion are acceptable)

#### Scenario: Bridge ignores the OLD deleted browser message types
- **WHEN** the bridge receives any of: `clear_steering_queue`, `clear_followup_slot`, `edit_followup_slot`, `edit_followup_entry` (with the OLD pi-mutation semantics), `remove_followup_entry` (with the OLD semantics), `promote_followup_entry` (with the OLD semantics)
- **AND** these arrive through a stale client or test injection
- **THEN** the bridge router SHALL NOT have a `case` arm for any of them
- **AND** the message SHALL be silently dropped (fall through to the default no-op arm)
- **AND** no `pi.*` method SHALL be called
- **AND** no `queue_update` SHALL be emitted
- **NOTE**: `edit_followup_entry`, `remove_followup_entry`, `promote_followup_entry` are RE-INTRODUCED with NEW bridge-buffer-only semantics in the ADDED requirements above. The negative-assertion test (`bridge-no-queue-mutation.test.ts`) MUST iterate only the names that remain permanently deleted: `clear_steering_queue`, `clear_followup_slot`, `edit_followup_slot`.

### Requirement: Follow-up display chip caps rendered height and scrolls on overflow

The `queue-chip-followup` display element in `QueuePanel` SHALL cap its rendered height and scroll internally when entry text exceeds that height, rather than growing unbounded with the entry length. The cap SHALL match the project's existing capped-content idiom (`max-h-80 overflow-auto`, 320px) used across tool renderers. The cap SHALL NOT apply to edit mode (`queue-followup-editor`), which is already height-gated by its `rows` limit.

#### Scenario: short entry renders at natural height
- **WHEN** `pendingQueues.followUp` contains a single short entry
- **THEN** `queue-chip-followup` SHALL render at its natural content height with no scrollbar

#### Scenario: oversized entry caps height and scrolls
- **WHEN** a follow-up entry's rendered text exceeds the chip height cap
- **THEN** `queue-chip-followup` SHALL constrain its height to the cap (`max-h-80`)
- **AND** SHALL expose a vertical scrollbar (`overflow-auto`) for the overflow
- **AND** SHALL NOT push the chat input or surrounding layout off-screen

#### Scenario: edit mode height-gating unchanged
- **WHEN** the user opens the inline editor (`queue-followup-editor`)
- **THEN** the editor SHALL remain gated by its existing `rows` limit
- **AND** the display chip's `max-h-80 overflow-auto` cap SHALL NOT alter editor behavior

### Requirement: Follow-up buffer enforces an aggregate byte ceiling

The bridge SHALL bound `bridgeFollowUp` by total retained bytes in addition to the existing entry-count cap. The ceiling SHALL default to `FOLLOWUP_BUFFER_MAX_BYTES = 32 * 1024 * 1024` (32 MiB) per session.

The ceiling SHALL be readable from an injected value rather than compared against a hardcoded literal at the admission site, so that boundary behaviour can be exercised with a small ceiling without allocating megabyte payloads. Overriding the ceiling SHALL change only the threshold — never the admission, refusal, or feedback logic.

An entry's size SHALL be computed as `Buffer.byteLength(text)` plus the length of each image's inline base64 bytes. Image `data` is base64, so its string length is exactly its byte count; `text` is measured with `byteLength` because `String.length` counts UTF-16 code units and under-counts non-Latin-1 text. The implementation SHALL NOT use `JSON.stringify` to measure.

The inline bytes SHALL be read through the canonical accessor `imageBlockData` (`packages/shared/src/image-block.ts`), so that an image block in EITHER accepted shape — flat pi `{ type, data, mimeType }` or nested Anthropic `{ type, source: { media_type, data } }` — is sized by its real bytes. A direct `.data` property read sizes a nested-shape block at zero and admits an unbounded hold past the ceiling.

#### Scenario: A nested-shape image is sized by its real bytes
- **WHEN** the buffer is empty and its ceiling is 1 KiB
- **AND** a follow-up send carries one image in the nested shape `{ type: "image", source: { type: "base64", media_type: "image/png", data: <4 KiB of base64> } }`
- **THEN** the entry SHALL be sized at its real byte count, not zero
- **AND** the send SHALL be refused by the byte ceiling

The total SHALL be **recomputed from the live entries at each admission check**, NOT maintained as a running counter. The buffer is mutated from many sites (push, system push, drain, edit, remove, promote, clear, matcher splice, session reset, and any future site); a counter that misses one decrement mis-enforces the ceiling permanently and silently. Recomputation over at most 20 entries makes drift structurally impossible and means every present and future removal path releases bytes without knowing the budget exists.

A push SHALL be admitted only when the resulting total would not exceed the ceiling. On refusal the bridge SHALL:

- NOT append the entry, in whole or in part,
- NOT strip images from the entry to make it fit,
- emit `command_feedback { command: "send_prompt", status: "error" }` identifying the byte ceiling as the cause.

The bridge SHALL NOT evict previously accepted entries to admit a new one. A prompt the user has already seen queued SHALL NOT disappear without their action.

Removing, clearing, or draining entries SHALL release their bytes, allowing subsequent sends.

#### Scenario: Overriding the ceiling changes only the threshold
- **WHEN** the buffer is constructed with a ceiling of 1 KiB
- **AND** a send whose entry size exceeds 1 KiB is attempted
- **THEN** the send SHALL be refused exactly as it would be at the 32 MiB default
- **AND** the refusal SHALL emit the same `command_feedback { status: "error" }` shape

#### Scenario: Send within the ceiling is admitted
- **WHEN** the buffer holds 4 MiB of entries
- **AND** the user sends a follow-up carrying 2 MiB of images
- **THEN** the entry SHALL be appended
- **AND** the accounted total SHALL become approximately 6 MiB

#### Scenario: Send that would exceed the ceiling is refused with feedback
- **WHEN** the buffer holds 30 MiB of entries
- **AND** the user sends a follow-up carrying 4 MiB of images
- **THEN** the bridge SHALL NOT append the entry
- **AND** the accounted total SHALL remain approximately 30 MiB
- **AND** the bridge SHALL emit `command_feedback { command: "send_prompt", status: "error" }` naming the byte ceiling

#### Scenario: An entry larger than the whole ceiling is refused, not truncated
- **WHEN** the buffer is empty
- **AND** the user sends a follow-up whose images total 40 MiB
- **THEN** the bridge SHALL refuse the entry entirely
- **AND** the bridge SHALL NOT append a text-only or image-stripped version of it
- **AND** the bridge SHALL emit `command_feedback { command: "send_prompt", status: "error" }`

#### Scenario: Ceiling is enforced independently of the entry-count cap
- **WHEN** the buffer holds 3 entries totalling 31 MiB
- **AND** the user sends a follow-up carrying 2 MiB of images
- **THEN** the send SHALL be refused on the byte ceiling despite the count being far below 20

#### Scenario: Removing an entry releases its bytes
- **WHEN** the buffer holds 31 MiB and a further send has just been refused
- **AND** the user removes an entry accounting for 10 MiB
- **AND** the user retries the refused send
- **THEN** the retried send SHALL be admitted

#### Scenario: The accounted total is derived, not accumulated
- **WHEN** entries are added and removed through any combination of push, drain, remove, promote, clear, and session reset
- **THEN** the admission check SHALL reflect the sum over the entries actually present at that moment
- **AND** no mutation path SHALL be able to leave the accounting inconsistent with the buffer contents

### Requirement: A refused system follow-up reports under its own command name

`enqueueSystemFollowup` (the plugin-originated path) SHALL enforce the same entry-count cap and byte ceiling as a user send. On refusal it SHALL emit `command_feedback { command: "enqueue_followup", status: "error" }` rather than borrowing `send_prompt`, so a programmatic refusal is not misattributed to a user action. A refused system nudge SHALL NOT be silently dropped.

#### Scenario: System follow-up refused at the entry cap
- **WHEN** `bridgeFollowUp` holds 20 entries
- **AND** a plugin enqueues a system follow-up via `dashboard:enqueue-followup`
- **THEN** the entry SHALL NOT be appended
- **AND** the bridge SHALL emit `command_feedback { command: "enqueue_followup", status: "error" }`

#### Scenario: System follow-up refused at the byte ceiling
- **WHEN** the buffer is within a few bytes of the 32 MiB ceiling
- **AND** a plugin enqueues a system follow-up large enough to breach it
- **THEN** the entry SHALL NOT be appended
- **AND** the bridge SHALL emit `command_feedback { command: "enqueue_followup", status: "error" }`

### Requirement: A dropped image is reported, never silently omitted

When image validation rejects an attachment (unsupported `mimeType`, missing or non-string `data`, or a non-object entry), the bridge SHALL emit `command_feedback { status: "error" }` identifying how many attachments were dropped and why. A validation drop SHALL NOT be reported only to the process log.

This applies wherever validation runs — the idle/steer send path and the follow-up buffer path share one validation implementation.

Validation SHALL read an image's mime through the canonical accessor `imageBlockMime` (`packages/shared/src/image-block.ts`), so that a block in either accepted shape is judged against the allow-list on its real mime. A block whose mime is carried nested (`source.media_type`) SHALL NOT be rejected as untyped. The allow-list itself (`image/jpeg`, `image/png`, `image/gif`, `image/webp`) is unchanged and SHALL NOT be widened by this change.

#### Scenario: A nested-shape image is not dropped as invalid
- **WHEN** the user sends a follow-up while streaming with one image whose mime is carried as `source.media_type: "image/png"`
- **THEN** the buffered entry SHALL carry that image
- **AND** the emitted `queue_update` SHALL report `imageCount: 1`
- **AND** the bridge SHALL NOT emit any validation `command_feedback`

#### Scenario: One bad attachment among several is reported
- **WHEN** the user sends a follow-up while streaming with three images, one of which has `mimeType: "image/svg+xml"`
- **THEN** the buffered entry SHALL carry the two valid images
- **AND** the emitted `queue_update` SHALL report `imageCount: 2` for that entry
- **AND** the bridge SHALL emit `command_feedback { status: "error" }` stating that one attachment was dropped as an unsupported type

#### Scenario: All attachments valid produces no feedback
- **WHEN** the user sends a follow-up with two images of supported types
- **THEN** the entry SHALL carry both images
- **AND** the bridge SHALL NOT emit any validation `command_feedback`

### Requirement: Queued follow-up chip indicates attached images

`QueuePanel` SHALL render an attachment indicator, carrying `data-testid="queue-followup-attachments"`, on a follow-up chip whose entry reports `imageCount > 0`, showing the count. The chip SHALL NOT render image thumbnails or previews — the bytes are not available to the client by design.

A chip whose entry reports `imageCount: 0` SHALL render exactly as before, with no indicator.

#### Scenario: Chip shows an indicator for an image-bearing entry
- **WHEN** `pendingQueues.followUp` is `[{ text: "describe", imageCount: 2 }]`
- **THEN** the chip SHALL display the text "describe"
- **AND** `queue-followup-attachments` SHALL be present and show the count 2
- **AND** the chip SHALL NOT render any image thumbnail

#### Scenario: Text-only chip is unchanged
- **WHEN** `pendingQueues.followUp` is `[{ text: "plain", imageCount: 0 }]`
- **THEN** the chip SHALL display the text "plain"
- **AND** `queue-followup-attachments` SHALL NOT be present in the DOM

#### Scenario: Indicator survives an edit
- **WHEN** a chip displays an attachment indicator for an image-bearing entry
- **AND** the user edits that entry's text and submits
- **THEN** the updated chip SHALL still present `queue-followup-attachments` with the same count

### Requirement: Client tolerates legacy string follow-up entries

The client SHALL normalise each `pendingQueues.followUp` element on read, accepting either the current `{ text, imageCount }` object or a bare `string` (treated as `{ text: <value>, imageCount: 0 }`).

This guards the window in which an already-loaded browser tab running pre-change client code receives a post-change payload, or the reverse. Without it a stale tab renders `[object Object]` in the chip.

#### Scenario: Object entry renders normally
- **WHEN** the client receives `pendingQueues.followUp = [{ text: "hello", imageCount: 1 }]`
- **THEN** the chip SHALL render "hello" with `queue-followup-attachments` showing 1

#### Scenario: Legacy string entry renders without an indicator
- **WHEN** the client receives `pendingQueues.followUp = ["hello"]`
- **THEN** the chip SHALL render "hello"
- **AND** `queue-followup-attachments` SHALL NOT be present
- **AND** no `[object Object]` text SHALL appear

### Requirement: Bridge follow-up drain loop runs on agent_settled with pop-before-send invariant

The bridge SHALL schedule `drainFollowupQueue()` via `setTimeout(_, 0)` from its `agent_settled` handler, and SHALL NOT schedule it from `agent_end`. pi emits `agent_settled` once per run, after any auto-retry attempts and queued-message continuations, and only after it has cleared its active-run state. The `setTimeout` lets the send observe a settled, idle session instead of being deferred by pi into its settle-emission queue.

The drain function SHALL enforce the following invariants in order:

1. **Re-entrancy lock**: a boolean `isDraining` SHALL prevent overlapping drain frames. Set true after gates pass; cleared in `finally`. Re-entrant calls early-return.
2. **Empty-buffer gate**: if the steer buffer and `bridgeFollowUp` are both empty, drain bails immediately.
3. **TUI-coexistence gate**: if `ctx.hasPendingMessages()` returns true, drain bails.
4. **Single idle check**: if `ctx.isIdle()` returns false (a run has already started, e.g. a TUI prompt or another extension's settle action), drain SHALL return without popping and without re-scheduling itself. The next `agent_settled` drains.
5. **Pop FIRST**: the drain SHALL take the oldest held steer when the steer buffer is non-empty, else `bridgeFollowUp.shift()`, BEFORE any pi call. A drained steer that carries a `promptId` SHALL be acknowledged with `prompt_received { fresh: false, promptId }`.
6. **Emit BEFORE send**: `emitQueueUpdate()` SHALL fire reflecting the popped state BEFORE calling pi.
7. **Fresh-turn send, NO deliverAs**: the drain SHALL call `pi.sendUserMessage(content)` with NO options, where `content` is the entry's text alone when it carries no images, or a content array `[{type:"text"}, {type:"image"}...]` when it does.
8. **Catch + drop on pi error**: any synchronous exception from `pi.sendUserMessage` SHALL be caught, logged as `console.warn` containing "drainFollowupQueue" and "entry lost", and the entry SHALL NOT be re-pushed. pi's extension `sendUserMessage` is fire-and-forget: an asynchronous rejection (e.g. compaction started) goes to pi's extension error channel, not to this catch, so it is not logged here.

The drain SHALL handle at most one entry per `agent_settled`, held steers before follow-ups; multiple queued entries drain across successive runs in FIFO order within each buffer. Draining an entry SHALL release its accounted bytes. A system follow-up (`enqueueSystemFollowup`) SHALL keep scheduling the same drain via `setTimeout(_, 0)`: shipped at once when idle, otherwise by the next `agent_settled`.

#### Scenario: agent_settled drains one entry, leaves the rest
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }, { text: "b" }, { text: "c" }]`
- **AND** `ctx.isIdle()` returns true AND `ctx.hasPendingMessages()` returns false
- **AND** `agent_settled` fires
- **THEN** the bridge SHALL `shift` the "a" entry, leaving "b" and "c"
- **AND** emit `queue_update` whose `followUp` texts are `["b", "c"]`
- **AND** call `pi.sendUserMessage("a")` with NO deliverAs option

#### Scenario: agent_end alone does not drain
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]`
- **AND** `agent_end` fires and no `agent_settled` follows
- **THEN** the bridge SHALL NOT call `pi.sendUserMessage`
- **AND** `bridgeFollowUp` SHALL remain `[{ text: "a" }]`

#### Scenario: Auto-retry chain drains once, after the final attempt
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]`
- **AND** pi runs two failed attempts and a successful third, each emitting `agent_end`, then one `agent_settled`
- **THEN** the bridge SHALL call `pi.sendUserMessage("a")` exactly once, after `agent_settled`

#### Scenario: Busy at drain time — no pop, no retry loop
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]`
- **AND** `agent_settled` fires but `ctx.isIdle()` returns false when the drain runs
- **THEN** the bridge SHALL NOT pop or send
- **AND** SHALL NOT schedule a timed retry
- **AND** on the next `agent_settled` with `ctx.isIdle()` true, it SHALL send "a"

#### Scenario: An aborted run's settle drains the next entry
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]` and the user aborts the running turn
- **AND** pi emits `agent_settled` with `aborted: true`, `ctx.isIdle()` returns true and `ctx.hasPendingMessages()` returns false
- **THEN** the bridge SHALL call `pi.sendUserMessage("a")` once, as the `agent_end`-triggered drain did before

#### Scenario: Drain preserves image attachments
- **WHEN** `bridgeFollowUp` is `[{ text: "describe", images: [PNG] }]` and the drain gates pass
- **THEN** the bridge SHALL call `pi.sendUserMessage` with a content array containing `{ type: "text", text: "describe" }` and `{ type: "image", data: <PNG data>, mimeType: "image/png" }`, passing NO send options

#### Scenario: Text-only entry sends a bare string
- **WHEN** `bridgeFollowUp` is `[{ text: "plain" }]` and the drain gates pass
- **THEN** the bridge SHALL call `pi.sendUserMessage("plain")` with a string argument and NO send options

#### Scenario: Pop is observable BEFORE the pi.sendUserMessage call
- **WHEN** spies record the order of `bridgeFollowUp.shift` and `pi.sendUserMessage`
- **THEN** `shift` SHALL appear BEFORE `sendUserMessage`

#### Scenario: pi.sendUserMessage throws — entry is lost, not re-queued
- **WHEN** `bridgeFollowUp` is `[{ text: "a" }]` and `pi.sendUserMessage` throws synchronously during the drain
- **THEN** the bridge SHALL log a warning containing "drainFollowupQueue" and "entry lost"
- **AND** `bridgeFollowUp` SHALL remain `[]`

#### Scenario: Draining an image-bearing entry releases its bytes
- **WHEN** the drain ships an entry carrying 5 MiB of image data
- **THEN** the buffer's accounted byte total SHALL drop by that entry's size

#### Scenario: TUI coexistence — bridge waits for pi's own queue
- **WHEN** `bridgeFollowUp` is `[{ text: "dashboard-msg" }]` and `ctx.hasPendingMessages()` returns true at drain time
- **THEN** the bridge SHALL NOT drain, and `bridgeFollowUp` SHALL remain unchanged

#### Scenario: Re-entrancy lock prevents double-drain
- **WHEN** the drain is mid-execution for entry "a" and a second drain call arrives re-entrantly
- **THEN** the second call SHALL early-return without popping

#### Scenario: Held steer drains before follow-ups
- **WHEN** the steer buffer holds `"s"` and `bridgeFollowUp` holds `"f"`
- **AND** pi emits `agent_settled` with the session idle and no pending messages
- **THEN** the drain SHALL send `"s"` with no `deliverAs` and keep `"f"`

#### Scenario: Held steer alone is not blocked by the empty-buffer gate
- **WHEN** the steer buffer holds `"s"` and `bridgeFollowUp` is empty
- **AND** pi emits `agent_settled` with the session idle and no pending messages
- **THEN** the drain SHALL send `"s"`

### Requirement: Bridge maintains steer and follow-up buffers

The bridge SHALL keep two per-session in-memory buffers: held dashboard steers `{ id, text, images?, promptId? }` and `bridgeFollowUp` `{ text, images? }` (unchanged). A steer leaves its buffer only when handed to pi, cancelled, or shipped by the settle drain; `message_start` never changes it. Both feed one `queue_update` of views without image bytes. Session change (new / fork / resume) resets both and emits `queue_update` once.

#### Scenario: Bridge records a steer mid-stream
- **WHEN** the agent is streaming
- **AND** the bridge receives a steer `"focus on X"`
- **THEN** the steer buffer SHALL hold one entry with text `"focus on X"`
- **AND** the bridge SHALL emit `queue_update`

#### Scenario: message_start never touches held steers
- **WHEN** the steer buffer holds `"hello"`
- **AND** pi emits user `message_start` with content `"hello"` (for example a TUI-typed message)
- **THEN** the steer buffer SHALL still hold `"hello"`

#### Scenario: Follow-up matcher is a no-op for buffered entries
- **WHEN** `bridgeFollowUp` is `[{ text: "queued by dashboard" }]` (buffered, not yet drained)
- **AND** the drain loop pops that entry and sends it via `pi.sendUserMessage` with no `deliverAs`
- **AND** pi emits user `message_start` with content `"queued by dashboard"`
- **THEN** the follow-up matcher SHALL find no entry and SHALL NOT emit `queue_update`

#### Scenario: Session-change resets both structures
- **WHEN** the bridge handles `session_start` with `reason ∈ {"new", "fork", "resume"}`
- **AND** either buffer is non-empty
- **THEN** the bridge SHALL empty both buffers
- **AND** the bridge SHALL emit `queue_update { steering: [], followUp: [] }` once

#### Scenario: Session-change releases buffered image bytes
- **WHEN** either buffer holds an entry carrying images
- **AND** the bridge handles `session_start` with `reason: "resume"`
- **THEN** both buffers SHALL become empty
- **AND** each buffer's accounted byte total SHALL return to zero

### Requirement: Steer ids are unique across bridge lifetimes

Each held steer SHALL get an `id` that is never reused within a session, including across bridge restarts (for example an instance nonce plus a sequence number), so a cancel sent before a restart can never match a new entry.

#### Scenario: Id from before a reload never matches
- **WHEN** the browser holds steer id `X` from a bridge instance that has since reloaded
- **AND** the new bridge instance holds a new steer
- **THEN** the new steer's id SHALL differ from `X`

### Requirement: Bridge re-announces its queues on register

On every register or re-register with the server, the bridge SHALL emit `queue_update` with its current buffers, including when both are empty, so no stale steer bubble survives a bridge restart.

#### Scenario: Reload clears stale bubbles
- **WHEN** the server cached `pendingQueues.steering` with one entry
- **AND** the bridge reloads with empty buffers and re-registers
- **THEN** the bridge SHALL emit `queue_update { steering: [], followUp: [] }`

### Requirement: Streaming steers are buffered in the bridge

When the agent is streaming and the bridge receives a non-command `send_prompt` with `delivery: "steer"`, it SHALL validate its images as follow-ups do, push `{ id, text, images?, promptId? }` into the steer buffer, and emit `queue_update`. It SHALL NOT call `pi.sendUserMessage` at send time. Follow-up routing is unchanged. Idle sends of either delivery go straight to pi and bypass both buffers.

#### Scenario: Steer send during streaming buffers in bridge
- **WHEN** the agent is streaming
- **AND** the bridge receives `send_prompt { text: "focus on auth", delivery: "steer", images: [img] }`
- **THEN** the bridge SHALL push `{ id, text: "focus on auth", images: [img] }` to the steer buffer
- **AND** the bridge SHALL emit `queue_update` whose `steering` holds `{ id, text: "focus on auth", imageCount: 1 }`
- **AND** the bridge SHALL NOT call `pi.sendUserMessage` for this message

#### Scenario: Follow-up send while streaming still buffers as before
- **WHEN** the agent is streaming
- **AND** the bridge receives `send_prompt { text: "second", delivery: "followUp" }`
- **THEN** the bridge SHALL push `{ text: "second" }` to `bridgeFollowUp`
- **AND** the steer buffer SHALL stay unchanged

#### Scenario: Idle steer bypasses the steer buffer
- **WHEN** the agent is idle
- **AND** the bridge receives `send_prompt { text: "hi", delivery: "steer" }`
- **THEN** the bridge SHALL call `pi.sendUserMessage("hi", { deliverAs: "steer" })`
- **AND** the steer buffer SHALL stay unchanged

#### Scenario: Invalid image dropped and reported at admission
- **WHEN** a streaming steer carries one valid and one oversized image
- **THEN** the steer buffer entry SHALL carry only the valid image
- **AND** the bridge SHALL send command feedback for `send_prompt` naming the dropped image

### Requirement: A steer's promptId is acknowledged when it reaches pi

The `prompt_received` ack sent when a streaming steer is buffered SHALL carry `fresh: false` and no `promptId`. When the bridge later hands that steer to pi (at `turn_end` or by the settle drain), it SHALL emit `prompt_received { fresh: false, promptId }` with the entry's `promptId`, if it had one.

#### Scenario: promptId follows the hand-off
- **WHEN** the agent is streaming
- **AND** the bridge receives `send_prompt { text: "x", delivery: "steer", promptId: "p1" }`
- **THEN** the bridge SHALL emit `prompt_received { fresh: false }` without `promptId`
- **AND** when it hands `"x"` to pi it SHALL emit `prompt_received { fresh: false, promptId: "p1" }`

#### Scenario: Cancelled steer never acks its promptId
- **WHEN** a held steer with `promptId: "p1"` is cancelled
- **THEN** the bridge SHALL NOT emit `prompt_received` carrying `promptId: "p1"`

### Requirement: Bridge hands held steers to pi at turn_end before pi drains

In its `turn_end` handler, which pi awaits before draining its steer queue, the bridge SHALL hand off held steers only when the event's `outcome` is `"completed"`: `"one-at-a-time"` (pi's default `steeringMode`) takes the oldest entry, `"all"` takes every entry. It SHALL remove the taken entries from the buffer and emit `queue_update` in one synchronous step, then call `pi.sendUserMessage(content, { deliverAs: "steer" })` for each, oldest first, yielding one macrotask after each send.

#### Scenario: One-at-a-time hands off the head only
- **WHEN** `steeringMode` is `"one-at-a-time"` and the steer buffer holds `"a"`, `"b"`
- **AND** pi fires `turn_end` with `outcome: "completed"`
- **THEN** the bridge SHALL remove `"a"` and send it with `deliverAs: "steer"`
- **AND** `"b"` SHALL stay held

#### Scenario: All mode hands off every entry in order
- **WHEN** `steeringMode` is `"all"` and the steer buffer holds `"a"`, `"b"`
- **AND** pi fires `turn_end` with `outcome: "completed"`
- **THEN** the bridge SHALL remove both in one step, then send `"a"` before `"b"`

#### Scenario: Aborted or errored turn hands nothing off
- **WHEN** the steer buffer holds `"a"`
- **AND** pi fires `turn_end` with `outcome: "aborted"` or `"error"`
- **THEN** `"a"` SHALL stay held
- **AND** the bridge SHALL NOT call `pi.sendUserMessage`

#### Scenario: Handed-off steer is delivered in the same boundary
- **WHEN** the bridge hands `"a"` to pi during a completed `turn_end`
- **AND** pi enqueues `"a"` before its post-`turn_end` steering poll
- **THEN** pi SHALL deliver `"a"` as a user message before its next LLM call

#### Scenario: A late enqueue defers the hand-off by one boundary
- **WHEN** the bridge hands `"a"` to pi during a completed `turn_end`
- **AND** an extension `input` handler delays pi's enqueue of `"a"` until after its post-`turn_end` steering poll
- **THEN** `"a"` SHALL be delivered at a later boundary, not lost

#### Scenario: Images ride the hand-off
- **WHEN** a held entry carries two images
- **AND** the bridge hands it off
- **THEN** the content passed to `pi.sendUserMessage` SHALL hold the text and both images

#### Scenario: Cancel during a hand-off cannot reach a taken entry
- **WHEN** `"all"` mode takes entries `1` and `2` and a `remove_steering_entry { id: "2" }` is handled during the yield after sending `1`
- **THEN** the remove SHALL be refused as already sent
- **AND** `2` SHALL be sent

### Requirement: Held steers are cancellable until hand-off

The bridge SHALL handle `remove_steering_entry { sessionId, id }` by removing the held entry with that `id`, and `clear_steering_entries { sessionId }` by removing every held entry; each SHALL emit `queue_update`. A remove whose `id` is not held SHALL change nothing and SHALL send command feedback that the steer was already sent or cancelled. No path SHALL call a pi method.

#### Scenario: Cancel one held steer
- **WHEN** the steer buffer holds entries `1` and `2`
- **AND** the bridge receives `remove_steering_entry { id: "2" }`
- **THEN** the buffer SHALL hold entry `1` only
- **AND** the bridge SHALL emit `queue_update`

#### Scenario: Late cancel after hand-off is refused
- **WHEN** entry `1` was handed to pi at `turn_end`
- **AND** the bridge receives `remove_steering_entry { id: "1" }`
- **THEN** both buffers SHALL be unchanged
- **AND** the bridge SHALL send command feedback for `remove_steering_entry` saying the steer was already sent or cancelled

#### Scenario: Clear all empties the steer buffer
- **WHEN** the steer buffer holds `1`, `2`, `3`
- **AND** the bridge receives `clear_steering_entries`
- **THEN** the steer buffer SHALL be empty
- **AND** `bridgeFollowUp` SHALL be unchanged

#### Scenario: Server relays steer mutations
- **WHEN** a browser sends `remove_steering_entry { sessionId: "S", id: "2" }`
- **THEN** the server SHALL forward it unchanged to the bridge of session `S`

### Requirement: Held steers drain as fresh prompts when the run settles

On `agent_settled`, if held steers remain (sent after the last completed `turn_end`, no handler ran, or the run aborted or failed), the settle drain SHALL ship the oldest one as a fresh prompt with its images, ahead of any follow-up, one entry per settle, under the follow-up drain's lock and idle/pending gates.

#### Scenario: Steer sent after the last turn_end drains first
- **WHEN** the steer buffer holds `"a"` and `bridgeFollowUp` holds `"b"`
- **AND** pi emits `agent_settled` and the session is idle with no pending messages
- **THEN** the bridge SHALL send `"a"` as a fresh prompt and remove it from the steer buffer
- **AND** `"b"` SHALL stay in `bridgeFollowUp` for a later settle

#### Scenario: Held steer after abort drains at settle
- **WHEN** the steer buffer holds `"a"`
- **AND** the user aborts the run and pi emits `agent_settled` with `aborted: true`
- **THEN** the drain SHALL treat `"a"` exactly as it treats a follow-up after an abort

### Requirement: Steer buffer enforces the follow-up bounds

The steer buffer SHALL apply the same entry cap and aggregate byte ceiling as the follow-up buffer, independently. A steer that would exceed either bound SHALL be refused whole, never stripped of images, and the refusal SHALL be reported as command feedback for `send_prompt`.

#### Scenario: Oversized steer refused whole
- **WHEN** a streaming steer's images would push the steer buffer past its byte ceiling
- **THEN** the bridge SHALL NOT add the entry
- **AND** the bridge SHALL send command feedback for `send_prompt` naming the limit

### Requirement: Pending steer bubbles offer cancel, clear-all and an image marker

Each `pendingQueues.steering[]` entry SHALL render as a user-style bubble at the bottom of `ChatView`, keyed by `id`, with a `STEERING` header and spinner. Each bubble SHALL show the follow-up ✕ remove control in its body row; `imageCount > 0` SHALL show the follow-up image badge. From two entries, the follow-up lane's `Clear all` SHALL render below the stack. No confirmation.

#### Scenario: Pending steer appears at the bottom of chat
- **WHEN** `pendingQueues.steering` is `[{ id: "1", text: "focus on X", imageCount: 0 }]`
- **AND** the message list ends with an assistant message
- **THEN** `ChatView` SHALL render "focus on X" as a bubble after the assistant message with a `STEERING` header and spinner
- **AND** the bubble SHALL render a `pending-steer-cancel-1` control

#### Scenario: Image count badge on a steer with images
- **WHEN** a steering entry has `imageCount: 2`
- **THEN** its bubble SHALL render `pending-steer-attachments` showing `2`

#### Scenario: Clear all from two entries
- **WHEN** `pendingQueues.steering` holds two entries
- **THEN** `pending-steer-clear-all` SHALL render below the stack
- **AND** with one entry it SHALL NOT render

#### Scenario: Cancel sends a remove by id
- **WHEN** the user clicks `pending-steer-cancel-1`
- **THEN** the client SHALL send `remove_steering_entry { sessionId, id: "1" }`
- **AND** no confirmation dialog SHALL open

#### Scenario: Steer chip disappears when the buffer clears
- **WHEN** `pendingQueues.steering` transitions from one entry to `[]`
- **THEN** the inline bubble SHALL disappear

### Requirement: Client tolerates legacy string steering entries

For one release the client SHALL accept `pendingQueues.steering` elements that are plain strings, rendering each as a `STEERING` bubble with `imageCount: 0` and no cancel control (no `id` to target).

#### Scenario: Legacy string entry renders without cancel
- **WHEN** `pendingQueues.steering` is `["focus on X"]`
- **THEN** `ChatView` SHALL render a `STEERING` bubble for "focus on X"
- **AND** the bubble SHALL NOT render a cancel control
