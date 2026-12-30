## Purpose

Minimizes data transfer between server and browser by using delta event replay instead of full replay on every reconnect. The browser tracks the highest received sequence number per session and sends it on subscribe; the server returns only new events. The bridge sends entry counts so the server can skip wiping the event store on reconnect when the session hasn't changed.

## Requirements

### Requirement: Client-side sequence tracking
The browser client SHALL maintain a `maxSeqMap: Map<string, number>` that tracks the highest event sequence number received per session. The map SHALL be updated on every `event` message (from `msg.seq`) and every `event_replay` batch (from the last event's `seq` in the batch).

#### Scenario: Live event updates maxSeq
- **WHEN** the browser receives an `event` message with `sessionId: "s1"` and `seq: 42`
- **THEN** `maxSeqMap.get("s1")` SHALL be updated to `42` (if greater than current value)

#### Scenario: Replay batch updates maxSeq
- **WHEN** the browser receives an `event_replay` message with events `[{seq:10,...}, {seq:11,...}, {seq:12,...}]`
- **THEN** `maxSeqMap` for that session SHALL be updated to `12`

#### Scenario: Empty replay does not reset maxSeq
- **WHEN** the browser receives an `event_replay` with an empty events array
- **THEN** `maxSeqMap` for that session SHALL remain unchanged

### Requirement: Delta subscribe using lastSeq
The browser client SHALL send the tracked `maxSeq` as `lastSeq` when subscribing to a session. The server SHALL return only events with `seq > lastSeq`.

#### Scenario: Re-subscribe after reconnect with existing state
- **WHEN** the browser reconnects and re-subscribes to session "s1" with `maxSeqMap.get("s1") === 50`
- **THEN** the subscribe message SHALL include `lastSeq: 50`
- **AND** the server SHALL return only events with `seq > 50`

#### Scenario: First-time subscribe
- **WHEN** the browser subscribes to a session not in `maxSeqMap`
- **THEN** the subscribe message SHALL include `lastSeq: 0` (full replay)

### Requirement: Reset seq on session_state_reset
When the browser receives a `session_state_reset` message for a session, it SHALL reset that session's entry in `maxSeqMap` to `0` and rebuild the session's `SessionState` from the replay that follows. The next event replay from the server will be a full replay. While a view shows the session, the browser SHALL keep displaying the previous transcript until that replay ends (`isLast`), then show the rebuilt transcript without dropping an entry it showed before, matching entries by session-file entry identity rather than sequence number, so no entry appears twice (see `headless-reload` "Reload never clears the visible transcript").

#### Scenario: Bridge reconnect triggers reset
- **WHEN** the browser receives `session_state_reset` for session "s1"
- **THEN** `maxSeqMap.get("s1")` SHALL be reset to `0`
- **AND** the session's `SessionState` SHALL be rebuilt from the following replay

#### Scenario: Open session view across a reset
- **WHEN** a view shows session "s1" and the browser receives `session_state_reset` for it, then a replay ending with `isLast: true`
- **THEN** the view SHALL never show an empty transcript in between
- **AND** after the replay it SHALL show every entry it showed before plus every replayed entry added since

### Requirement: Server detects stale lastSeq
When a browser subscribes with `lastSeq` greater than the server's highest stored seq for that session, the server SHALL send `session_state_reset` followed by a full replay from seq 1.

#### Scenario: Client has higher seq than server (server restarted)
- **WHEN** browser subscribes with `lastSeq: 500` but server's max stored seq for that session is `10`
- **THEN** server SHALL send `session_state_reset` for that session
- **AND** server SHALL replay all events from seq 1

#### Scenario: Client lastSeq within server range
- **WHEN** browser subscribes with `lastSeq: 50` and server has events up to seq `100`
- **THEN** server SHALL replay events with seq 51–100 (no reset needed)

### Requirement: Bridge event count for skip-wipe detection
The bridge extension SHALL include an `eventCount` field in the `session_register` message, representing the number of conversation entries in the current session branch. A bridge that supports it SHALL also include `leafEntryId` (the id of the last entry of that branch) and `liveTailOpen` (true when a turn is in progress — the same value the bridge then uses for its own replay); both are optional. The server SHALL store `eventCount` as `lastEntryCount` (and `leafEntryId` with it) and compare against them on subsequent reconnects to decide whether to wipe the event store. A wipe SHALL be skipped only for a register that carries `leafEntryId`, which a bridge sends only when it also marks replayed events; a register without it SHALL always wipe. For a match with an earlier bridge register, the wipe SHALL be skipped only when the stored events are complete: the replay that filled the store ended with `replay_complete`. A cold hydration SHALL also record a fingerprint of the hydrated branch (entry count, leaf entry id, and the store's highest seq after the insert). A register SHALL skip the wipe for that fingerprint only when `eventCount` and `leafEntryId` match it, `liveTailOpen` is `false`, and the store has not changed since the hydration. The kept store then equals what the bridge replay would have stored, apart from event timestamps and context-window metadata, which are accepted differences.

#### Scenario: Event count matches — skip wipe
- **WHEN** bridge reconnects with `session_register { sessionId: "s1", eventCount: 200, leafEntryId: "e200" }` and the server's stored `lastEntryCount` and leaf for session "s1" are `200` and `"e200"`, recorded by an earlier bridge register whose replay ended with `replay_complete`, and events exist in the event store
- **THEN** the server SHALL NOT call `deleteEventsForSession("s1")`
- **AND** the server SHALL NOT send `session_state_reset` to browsers at register
- **AND** the server SHALL leave bridge replay mode after receiving `replay_complete`

#### Scenario: A replay over a complete store was cut off — skip wipe
- **WHEN** the server kept a complete store for a register, the socket closed before that replay's `replay_complete`, and the bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL NOT wipe the stored events

#### Scenario: The replay that filled the store was cut off — full wipe
- **WHEN** the socket closed before `replay_complete` during the replay that was filling the store of session "s1", and the bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL perform the full wipe
- **AND** after the new replay the store SHALL hold the whole branch

#### Scenario: The session timed out after a complete replay — skip wipe
- **WHEN** a session with a complete store was unregistered by heartbeat timeout and its bridge reconnects with the same `eventCount` and `leafEntryId`
- **THEN** the server SHALL NOT wipe the stored events

#### Scenario: Event count mismatch — full wipe
- **WHEN** bridge reconnects with `session_register { sessionId: "s1", eventCount: 150 }` but the server's stored `lastEntryCount` for "s1" is `200`
- **THEN** the server SHALL call `deleteEventsForSession("s1")`
- **AND** the server SHALL send `session_state_reset` to browser subscribers

#### Scenario: No eventCount provided — full wipe (backward compat)
- **WHEN** bridge reconnects with `session_register` without `eventCount`
- **THEN** the server SHALL perform the existing full wipe behavior

#### Scenario: Session ID changed — always full wipe
- **WHEN** bridge reconnects with a different `sessionId` than previously registered on the same WebSocket
- **THEN** the server SHALL perform the full wipe regardless of `eventCount`

#### Scenario: Old bridge with a matching eventCount — full wipe
- **WHEN** a bridge that sends no `leafEntryId` reconnects with an `eventCount` equal to the stored `lastEntryCount`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Resume after browsing a cold session — skip wipe
- **WHEN** an ended session was cold-hydrated from a transcript whose branch has 6,531 entries and leaf entry id `e-last`, and nothing was inserted for it since
- **AND** a bridge then registers it with `eventCount: 6531`, `leafEntryId: "e-last"`, `liveTailOpen: false`
- **THEN** the server SHALL NOT wipe the stored events and SHALL NOT send `session_state_reset`
- **AND** the replayed events SHALL NOT be inserted again

#### Scenario: Hydration-learned fingerprint with a different leaf — full wipe
- **WHEN** a cold-hydrated session is registered with a matching `eventCount` but a different `leafEntryId`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Hydration-learned fingerprint while a turn is in progress — full wipe
- **WHEN** a cold-hydrated session is registered with matching `eventCount` and `leafEntryId` but `liveTailOpen: true`
- **THEN** the server SHALL perform the full wipe, so the bridge's still-open tool calls replace the hydration's closed ones

#### Scenario: Old bridge without leafEntryId after cold hydration — full wipe
- **WHEN** a cold-hydrated session is registered with a matching `eventCount` but no `leafEntryId` or no `liveTailOpen`
- **THEN** the server SHALL perform the full wipe

#### Scenario: Store changed after hydration — full wipe
- **WHEN** a cold-hydrated session receives a server-synthesized event (for example a session-end heal event) and is then registered with a matching fingerprint
- **THEN** the server SHALL perform the full wipe

#### Scenario: Transcript without a resolvable leaf records no fingerprint
- **WHEN** a cold hydration reads a transcript whose branch has no entry id
- **THEN** no fingerprint SHALL be recorded and the next register SHALL perform the full wipe

### Requirement: Suppress live events during paginated replay

When the server sends a paginated `event_replay` stream to a browser WebSocket — whether the subscribe was cold (`lastSeq: 0`, full replay of all stored events) or warm (`lastSeq > 0`, delta replay of seqs `> lastSeq`) — it SHALL suppress live `event` broadcasts to that specific WebSocket until the replay completes. Suppression applies whenever the server has a non-empty event set to replay (`events.length > 0`), evaluated on the PRE-compaction window (see `replay-stream-compaction`).

This rule exists because the client's `event_replay` reset rule

```
shouldReset = firstSeq != null && (firstSeq === 1 || firstSeq <= maxSeq)
```

uses a single per-session `maxSeq` that is bumped by both `event_replay` batches AND live `event` messages. If a live `event` interleaves between two paginated `event_replay` batches it advances `maxSeq` past the next batch's `firstSeq`, causing the next batch to misfire `shouldReset = true`, wipe the partially-built `SessionState`, and rebuild from only that batch's events. Net effect: the chat shows only the tail. Suppression+catch-up preserves the invariant that paginated `event_replay` batches arrive monotonically with no live-event interleaving on the same WebSocket.

Replay compaction may remove events from a batch, so batches MAY contain seq gaps. Gaps are valid and SHALL NOT affect the reset rule: seqs stay monotonically increasing across batches, and the replay high-water mark passed to `clearReplaying` is the PRE-compaction max seq of the window.

#### Scenario: Cold subscribe with stored events suppresses live broadcasts (regression)
- **WHEN** browser B subscribes to session "s1" with `lastSeq: 0` and the in-memory event store holds 228 events for "s1"
- **AND** the server begins sending paginated `event_replay` batches (200 per batch)
- **AND** a new live event with `seq: 105` arrives after the first batch (`firstSeq=1, lastSeq<=200`) but before the next batch
- **THEN** the server SHALL NOT send `event { seq: 105 }` to browser B until the paginated replay has completed (`isLast: true` sent)
- **AND** browser B's `maxSeqMap.get("s1")` SHALL NOT be advanced past the last replayed seq before the next batch arrives
- **AND** the next batch SHALL NOT trigger the `shouldReset` rule on the client

#### Scenario: Warm subscribe (delta) live event during replay is suppressed
- **WHEN** browser B subscribes to session "s1" with `lastSeq: 50` and the server starts replaying events 51..100
- **AND** a new live event with `seq: 101` arrives during the replay
- **THEN** the server SHALL NOT send `event { seq: 101 }` to browser B until the replay batch with `isLast: true` has been sent
- **AND** after replay completes, the server SHALL resume live broadcasting to browser B
- **AND** the server SHALL send event 101 to browser B (either as part of a catch-up `event_replay` if it falls within range, or as a live event after replay)

#### Scenario: Other browsers not replaying receive live events immediately
- **WHEN** browser A is subscribed and not replaying, and browser B is mid-replay (cold or warm)
- **AND** a new live event arrives
- **THEN** the server SHALL broadcast the event to browser A immediately
- **AND** the server SHALL suppress the event for browser B until B's replay completes

#### Scenario: Events during suppression are not lost — catch-up batch
- **WHEN** events with seqs 229, 230, 231 arrive while browser B is mid-replay (cold subscribe, paginated through seqs 1..228)
- **THEN** all three events SHALL be stored in the event store
- **AND** after the paginated replay completes, the server SHALL send events 229..231 to browser B as a single `event_replay { isLast: true }` catch-up batch (via `clearReplaying(ws, sessionId, lastSent)`)

#### Scenario: Compaction-dropped tail does not re-send events
- **WHEN** the replay window's highest-seq event is dropped by compaction
- **THEN** `clearReplaying` SHALL still receive that highest seq
- **AND** the catch-up batch SHALL NOT re-send any event at or below it

#### Scenario: Empty event set — no suppression marker set
- **WHEN** browser B subscribes to a session whose event store exists but is empty (`events.length === 0` for the subscribe range)
- **THEN** the server SHALL NOT call `markReplaying` for that WebSocket+session pair
- **AND** any subsequent live `event` SHALL be broadcast to browser B immediately

### Requirement: Stale running-tool reconcile
The client SHALL reconcile a tool-result row that has been in `running` state for
longer than a conservative threshold (`STALE_TOOL_MS`) without a `tool_execution_end`,
via a one-shot `GET /api/sessions/:sessionId/tool-result/:toolCallId?pending=1`. The reconcile
channel is HTTP, independent of the WebSocket send buffer whose back-pressure can drop
a live terminal event, so the heal cannot be re-dropped by the same condition. The
client SHALL interpret the response status as follows:

- **200**: apply the authoritative server result.
- **202** (`{ pending: true }`): the server believes the tool is still running. Keep
  the row `running` and re-arm. A 202 is a hint, not a fact: it SHALL count toward the
  row's unrecovered-probe count exactly like a 404, so a stale hint can never strand a
  row the Superseded terminal heal could otherwise finalize.
- **410**: the server recorded that this call's stored result was dropped, which is a fact
  that the call completed. Finalize the row at once via the existing `toolCallId`-keyed
  reducer path with `isError: false`, a "result no longer available" sentinel body and a
  `healedBy: "result_evicted"` detail. No later-inference proof is required.
- **404**: unknown. Count it toward the unrecovered-probe count, keep the row running
  and re-arm. Finalization is left to the Superseded terminal heal.

The client SHALL branch on `202` and `410` BEFORE any generic success test: a `202`
is a 2xx and SHALL NOT be treated as a result. The client SHALL NOT synthesize a
completion on 202 or 404.

The per-row bookkeeping the reconcile keeps across ticks (last attempt time and
consecutive not-found count, keyed per session and tool call) SHALL NOT grow
without bound over the lifetime of a session. On each reconcile tick, before
scanning for stale rows, the client SHALL discard bookkeeping for every key that
does not correspond to a tool-result row still in `running` state. A terminal
(complete/error/elided) row's bookkeeping is discarded even though the row itself
remains in session state — client state never evicts tool rows, so retaining
bookkeeping for present-but-terminal rows would leave the growth unbounded in
exactly the long-session case this requirement exists to bound.

Discarding is lossless with respect to reconcile behavior: both consuming scans
are gated on `running` status, so a discarded key is by construction one no scan
can reach; a row that is still running keeps its backoff and not-found count.
Consequently a long-lived session's reconcile bookkeeping SHALL be proportional
to the number of currently-running tool rows, not to the total number of tool
calls ever executed. A late in-flight reconcile response MAY re-insert a key for
a row that has since left `running`; such a key SHALL be discarded by the next
tick, so the bound holds.

Nested calls (tool events carrying `parentToolCallId`) are not tool-result rows the reconcile scans and SHALL NOT be reconciled; their terminal state is guaranteed by the root's terminal transition instead.

#### Scenario: Bookkeeping for completed rows is discarded
- **GIVEN** a long-lived session in which many tool calls have run and reached a terminal state
- **AND** the tool-result rows for those calls are still present in session state
- **WHEN** a reconcile tick runs
- **THEN** the reconcile bookkeeping SHALL retain entries only for rows still in `running` state
- **AND** the retained entry count SHALL NOT grow with the number of tool calls ever executed

#### Scenario: A still-running row keeps its backoff across a discard
- **GIVEN** a running tool row that has accumulated a consecutive not-found count
- **WHEN** a reconcile tick discards bookkeeping for other, terminal rows
- **THEN** that running row's last-attempt time and not-found count SHALL be unchanged
- **AND** its backoff and supersede-exhaustion behavior SHALL be unaffected

#### Scenario: Dropped terminal event reconciles from REST
- **WHEN** a tool card's `tool_execution_end` was dropped on the server→browser hop
  (the event is still recorded in the server store), and the row has been `running`
  for more than `STALE_TOOL_MS`
- **THEN** the client SHALL fetch the tool result by `toolCallId`
- **AND** on a completed result (HTTP 200) SHALL flip the row to its terminal
  (complete/error) state without a manual page refresh

#### Scenario: Genuinely slow tool is not falsely completed
- **WHEN** a tool is legitimately still executing, its inference is still the newest,
  and the reconcile route answers HTTP 202 `{ pending: true }` or HTTP 404
- **THEN** the client SHALL keep the running spinner and re-arm the reconcile timer
- **AND** SHALL NOT synthesize a completion
- **AND** a `{ pending: true }` body SHALL NOT be applied as a result

#### Scenario: Evicted result is finalized by supersede, not left running
- **WHEN** the server has no record of the call's result (its evicted-end record
  overflowed or was freed) and the REST route returns 404 repeatedly
- **THEN** the reconcile path SHALL NOT flip the row on a 404 (unchanged)
- **AND** finalization is delegated to the Superseded terminal heal, which fires only
  when a later assistant `message_start` proves the tool finished

#### Scenario: Server-vouched eviction is finalized immediately
- **WHEN** the reconcile route answers HTTP 410 for a `running` row
- **THEN** the client SHALL flip the row to `complete` with `healedBy: "result_evicted"`
  and a "result no longer available" body on that same tick
- **AND** SHALL NOT issue another reconcile request for that row
- **AND** SHALL increment the client heal counter and badge the card as evicted
- **AND** a genuine `tool_execution_end` arriving later SHALL overwrite the placeholder

#### Scenario: Bookkeeping for vanished rows is discarded
- **GIVEN** a session has executed many tool calls whose rows are no longer present
  in client state
- **WHEN** the next reconcile tick runs
- **THEN** the retained per-row bookkeeping SHALL contain entries only for tool
  rows that are still present
- **AND** the retained entry count SHALL NOT grow with the session's cumulative
  tool-call count

#### Scenario: Retained backoff state survives for live rows
- **GIVEN** a still-running tool row has already been attempted and returned 404
- **WHEN** the next reconcile tick prunes vanished keys
- **THEN** that row's last-attempt time and not-found count SHALL be preserved
- **AND** its backoff and 404 handling SHALL behave exactly as before the prune

#### Scenario: Nested call is never reconciled
- **WHEN** a nested call `call_1/1` has been running longer than `STALE_TOOL_MS`
- **THEN** the client SHALL NOT issue a reconcile request for it

### Requirement: Drop-site delivery instrumentation
Both silent event-drop points SHALL be observable. The server fanout SHALL, when it
skips a frame because `ws.bufferedAmount > MAX_WS_BUFFER`, increment a dropped-frame
counter and emit a rate-limited warning carrying `hop: "server→browser"`, `sessionId`,
`seq`, and `bufferedAmount`. The bridge `ConnectionManager` SHALL, when it evicts the
oldest buffered message that is not a control frame (see "Bridge send buffer never
evicts control frames") on ring-buffer overflow, increment a dropped-frame counter
and emit a rate-limited warning carrying `hop: "bridge→server"` and the dropped
message type. A buffered control frame SHALL NOT be evicted except when the control
bound of that requirement is exceeded. The bridge warning SHALL also carry per-type
counts of every frame dropped since the buffer last flushed (control-bound evictions
included), so a throttled line cannot hide what was lost.
Counters SHALL be exposed on the diagnostics/health surface.

#### Scenario: Server back-pressure drop is counted and logged
- **WHEN** the server fanout skips an event because `ws.bufferedAmount` exceeds
  `MAX_WS_BUFFER`
- **THEN** the server dropped-frame counter for that session SHALL increment
- **AND** a rate-limited warning with `hop`, `sessionId`, `seq`, and `bufferedAmount`
  SHALL be emitted (log-storms during a stall SHALL be rate-limited)

#### Scenario: Bridge ring-buffer eviction is counted and logged
- **WHEN** the bridge buffers an outgoing message while disconnected and overflow
  forces an eviction
- **THEN** the bridge dropped-frame counter SHALL increment
- **AND** a rate-limited warning with `hop: "bridge→server"` and the dropped message
  type SHALL be emitted

#### Scenario: Buffered session_register survives overflow
- **WHEN** a `session_register` is buffered and more non-control frames than the ring capacity
  follow it before the socket opens (the control queue stays within its cap)
- **THEN** the oldest non-control frames SHALL be evicted instead
- **AND** the `session_register` SHALL be sent when the socket opens, ahead of the
  frames buffered after it

#### Scenario: Buffered session_unregister survives overflow on a session switch
- **WHEN** a session switch buffers `session_unregister` for the old session and
  `session_register` for the new one, and more non-control frames than the ring capacity follow
  (the control queue stays within its cap)
- **THEN** both frames SHALL be kept, in that order
- **AND** the server SHALL remove the old session before registering the new one

#### Scenario: Overflow warning aggregates by type
- **WHEN** 9 990 `event_forward` frames and 3 `session_heartbeat` frames are evicted since the buffer last flushed
- **THEN** the warning SHALL report `event_forward` and `session_heartbeat` with their counts, not only the first dropped type

#### Scenario: Counters are exposed for observability
- **WHEN** the diagnostics/health payload is requested
- **THEN** it SHALL include the per-hop dropped-frame counters

### Requirement: Superseded terminal heal
The client SHALL finalize a `running` tool row whose authoritative result is
unrecoverable when the transcript proves the tool completed. A recorded eviction
(HTTP 410) is finalized directly by the Stale running-tool reconcile instead. A row is eligible only when
BOTH hold: (a) the base reconcile has returned an unrecovered answer (HTTP 404 or 202)
at least `SUPERSEDE_MIN_404` times for that row, AND (b) at least one assistant *inference*
strictly later than the inference that emitted the tool call has been applied for the
session, where an inference boundary is an assistant `message_start` (tracked as a
monotonic `assistantInferenceSeq`) — NOT `message_end` (which fires after its own
inference's tool), NOT the coarse per-user-cycle `turnCount`, and NOT a sibling
`tool_start` in the same inference. On
eligibility the client SHALL synthesize a `tool_execution_end` via the existing
`toolCallId`-keyed reducer path with `isError: false`, a sentinel result body, and a
`healedBy: "superseded"` detail, and SHALL increment a supersede-heal counter and render
a distinguishable badge. The synthesized state is `complete`; no new status enum value
is introduced.

#### Scenario: Unrecoverable-but-superseded card is finalized
- **WHEN** a tool row has been `running` past `STALE_TOOL_MS`, the reconcile route has
  returned 404 at least `SUPERSEDE_MIN_404` times, and a later assistant `message_start`
  exists after the tool call's inference
- **THEN** the client SHALL flip the row to `complete` with `healedBy: "superseded"` and
  a "result not captured (recovered)" body
- **AND** SHALL increment the supersede-heal counter and badge the card

#### Scenario: Parallel in-flight tool in the current inference is not falsely completed
- **WHEN** a tool row is `running`, its inference is still the newest (no later assistant
  `message_start` exists yet), even if a sibling `tool_start` in the same inference has
  appeared, or the emitting inference's own `message_end` has fired
- **THEN** the client SHALL NOT apply the supersede heal
- **AND** SHALL keep the running spinner

#### Scenario: Recovery still preferred — real result wins over placeholder
- **WHEN** a row was previously finalized by the supersede heal (`healedBy: "superseded"`)
  or the eviction heal (`healedBy: "result_evicted"`) and a genuine
  `tool_execution_end` later arrives (late reconcile 200, in-app full replay, or bridge
  reconnect re-sync)
- **THEN** the reducer SHALL overwrite the placeholder with the authoritative result
- **AND** a synthesized placeholder SHALL NOT overwrite a real completion nor another
  synthesized placeholder

#### Scenario: Fallback never fires before recovery is exhausted
- **WHEN** the base reconcile returns HTTP 200 before `SUPERSEDE_MIN_404` 404s accrue
- **THEN** the row is healed by the base reconcile with its real body
- **AND** the supersede heal SHALL NOT fire for that row

#### Scenario: Pending answers alone never finalize a running tool
- **WHEN** a tool's reconcile has answered HTTP 202 any number of times and no assistant
  `message_start` later than the tool's inference exists
- **THEN** the supersede heal SHALL NOT fire for it
- **AND** the row SHALL stay `running`

#### Scenario: A stale pending hint cannot strand a finished tool
- **WHEN** a tool's reconcile has answered HTTP 202 at least `SUPERSEDE_MIN_404` times
  and an assistant `message_start` later than the tool's inference exists
- **THEN** the supersede heal SHALL finalize the row with `healedBy: "superseded"`

### Requirement: Store-trim instrumentation
The in-memory event store SHALL make its shed paths observable. When
`trimBufferToLimit` drops events over the per-session cap it SHALL count the
total events dropped and, among them, how many were `tool_execution_end`; per
session it SHALL accumulate a trim total. When `evictIfNeeded` drops whole
session buffers under the cross-session LRU cap it SHALL count the sessions
evicted. These counters SHALL be cumulative for the process lifetime (not reset
on read) and SHALL be exposed via a `getTrimStats()` accessor on the store handle
returning `{ trimmedEvents: { total, toolExecutionEnd, bySession }, evictedSessions }`.
The `GET /api/health` payload SHALL carry these counters under a `storeTrim`
field, additively, without altering any existing field.

#### Scenario: Per-session trim of terminal events is counted
- **WHEN** a session exceeds the per-session event cap and `trimBufferToLimit`
  drops entries that include one or more `tool_execution_end` events
- **THEN** `getTrimStats().trimmedEvents.total` SHALL include every dropped event
- **AND** `getTrimStats().trimmedEvents.toolExecutionEnd` SHALL count exactly the
  dropped `tool_execution_end` events
- **AND** `getTrimStats().trimmedEvents.bySession` SHALL attribute the drop to the
  originating session

#### Scenario: Cross-session eviction is counted
- **WHEN** the number of cached session buffers exceeds the LRU cap and
  `evictIfNeeded` deletes one or more session buffers
- **THEN** `getTrimStats().evictedSessions` SHALL increment by the number of
  buffers deleted

#### Scenario: No trim yields zero counters
- **WHEN** a session stays within both the per-session and cross-session caps
- **THEN** `getTrimStats()` SHALL report zero for every counter
- **AND** `GET /api/health#storeTrim` SHALL report the same zeros

#### Scenario: Counters are exposed on the health surface
- **WHEN** the `/api/health` payload is requested
- **THEN** it SHALL include a `storeTrim` object with `trimmedEvents.total`,
  `trimmedEvents.toolExecutionEnd`, `trimmedEvents.bySession`, and
  `evictedSessions`, alongside the existing `droppedFrames` field

### Requirement: The bridge marks replayed events
Every `event_forward` a bridge sends as part of replaying history — the session-entry replay after a register, reconnect, or session switch, and the ACP adapter's event-log replay — SHALL carry `replay: true`. Live forwards SHALL NOT carry it. The field is optional; a server that does not know it ignores it.

#### Scenario: Reconnect replay is marked
- **WHEN** the bridge reconnects and replays the session branch
- **THEN** every `event_forward` of that replay SHALL carry `replay: true`
- **AND** `event_forward` messages sent after `replay_complete` SHALL NOT carry it

#### Scenario: ACP reattach replay is marked
- **WHEN** the ACP adapter replays its durable event log after a reattach
- **THEN** every replayed `event_forward` SHALL carry `replay: true`

### Requirement: A register supersedes an in-flight cold hydration
When a bridge registers a session while a cold hydration of that session is loading or about to write its result, the hydration result SHALL NOT be inserted into the event store. The bridge replay SHALL be the only source of the session's events, and subscribers SHALL receive it through the replay exit flush.

#### Scenario: Register during a slow cold load
- **WHEN** a browser subscribes to an ended session with a 20,000-entry transcript and the bridge registers it before the load finishes
- **THEN** the event store SHALL hold only the events from the bridge replay, with no hydrated copy alongside them

#### Scenario: Register after the load resolved but before its insert
- **WHEN** the cold load has resolved but its result has not been inserted when the bridge registers
- **THEN** the hydrated result SHALL be dropped

#### Scenario: Register during the hydration fan-out
- **WHEN** the hydration has been inserted and is still sending batches to subscribers when the bridge registers and the register wipes
- **THEN** no batch of the hydration fan-out SHALL reach a browser after the register's `session_state_reset`

### Requirement: No cold hydration during a bridge replay
A browser subscribe that arrives while the session is in bridge replay mode SHALL NOT start a cold hydration, whatever load source the session has, and SHALL NOT mark the data unavailable. If the store holds events, the subscribe SHALL be served from the store as today. If it is empty, the server SHALL send `event_replay { events: [], isLast: false }` at once and keepalives until the replay exit flush ends with `isLast: true`.

#### Scenario: Subscribe after register, before the first replayed insert
- **WHEN** a bridge has registered a session and a browser subscribes before any replayed event is stored
- **THEN** no cold hydration SHALL start
- **AND** the browser SHALL receive `event_replay { events: [], isLast: false }` at once, hydration heartbeats while it waits, and then the session's events from the replay exit flush ending with `isLast: true`

### Requirement: Bridge send buffer never evicts control frames to make room for non-control frames
While the WebSocket is not open, the bridge send buffer SHALL keep control frames (`session_register`, `session_unregister`, `replay_complete`, `commands_list`, `models_list`, `providers_list`) apart from other frames. Overflow means more than `maxBufferSize` non-control frames and SHALL evict only the oldest one. Control frames SHALL be bounded at 256 (oldest evicted and counted beyond that); retained frames SHALL flush in send order.

#### Scenario: Other control frames survive a replay flood
- **WHEN** `session_register`, `commands_list` and `replay_complete` are buffered around more `event_forward` frames than `maxBufferSize` before the socket opens
- **THEN** the flush on open SHALL send all three control frames and the most recent non-control frames
- **AND** the evicted frames SHALL be counted per type

#### Scenario: Wire order preserved after eviction
- **WHEN** control and non-control frames are interleaved in the buffer and overflow evicts non-control frames
- **THEN** the retained frames SHALL be sent in their original send order

#### Scenario: Control bound is finite
- **WHEN** more than 256 control frames are buffered while disconnected
- **THEN** the oldest control frame SHALL be evicted and counted
- **AND** the buffer SHALL NOT hold more than `maxBufferSize` non-control frames plus 256 control frames

#### Scenario: Eviction does not re-parse frames
- **WHEN** a 10 000-frame flood overflows the buffer
- **THEN** the frame type SHALL have been read once at send time and eviction SHALL NOT call `JSON.parse` on buffered frames
