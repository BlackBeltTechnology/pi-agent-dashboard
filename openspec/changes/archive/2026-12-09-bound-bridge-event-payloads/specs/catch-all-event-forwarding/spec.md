## MODIFIED Requirements

### Requirement: Subscribe to all pi core event types

The bridge extension SHALL subscribe to all pi core event types defined in the extension API, with the exception of `context` and `before_provider_request` which are excluded due to payload size.

The full subscription list SHALL include:
- Already handled with enrichment: `agent_start`, `agent_end`, `agent_settled`, `turn_start`, `turn_end`, `message_start`, `message_update`, `message_end`, `tool_execution_start`, `tool_execution_update`, `tool_execution_end`, `session_compact`, `model_select`, `thinking_level_select`
- New pass-through types: `tool_call`, `tool_result`, `user_bash`, `input`, `before_agent_start`, `resources_discover`, `session_before_switch`, `session_before_fork`, `session_before_compact`, `session_before_tree`, `session_tree`, `session_compact_failed`, `ui_prompt_start`, `ui_prompt_end`, `agent_before_settle`

Forwarding is otherwise 1:1 with subscription, with exactly SIX scoped
exceptions:

1. **Plugin-declared tool-update filter (tool scoped).** A
   `tool_execution_update` of a tool whose claiming plugin declared a
   tool-update filter (`plugin-tool-update-filter`) SHALL be forwarded with the
   declared paths removed. Core SHALL NOT coalesce or throttle any tool update.
   This is admissible only because the filter drops fields the owning plugin
   rebuilds from its own streams.
2. **System-role message exclusion (message-role scoped).** A `message_start`
   or `message_end` whose `message.role === "system"` SHALL NOT be forwarded, as
   specified in "pi 0.86 system-role messages are not forwarded" below.
   This is admissible only because the payload has no consumer anywhere downstream and
   carries no state the dashboard derives.
3. **Compaction-entry redaction (field scoped).** A `session_compact` event
   SHALL be forwarded without its `compactionEntry` field, as specified in
   "session_compact is forwarded without compactionEntry" below. This is admissible only
   because no dashboard code reads that field and the replay path already emits
   the event without it.
4. **Vault value redaction (value scoped).** While the session holds
   credential-vault values (see `credential-delivery`), every forwarded payload
   SHALL be a copy in which each exact occurrence of such a value is replaced by
   a redaction marker. For streamed tool output (`tool_execution_update`) and
   streamed message text (`message_update`), the bridge MAY delay forwarding the
   trailing characters of the stream, up to one fewer than the longest held
   value. The delayed characters SHALL be sent, masked, with the next update or
   the stream's end event, and in any case before any later event of the
   session is forwarded, so event order is preserved. Characters are delayed,
   never dropped. This is
   admissible only because the replaced text is a secret that no consumer may
   derive state from. While no values are held, this exception SHALL NOT apply.
5. **Boundary-payload redaction (field scoped).** These events SHALL be
   forwarded as copies without the listed fields: `turn_end` without
   `context`, `entries` and `toolResults`; `agent_before_settle` without
   `context` and `entries`; `session_before_compact` without `branchEntries`,
   `preparation.messagesToSummarize` and `preparation.turnPrefixMessages`;
   `session_before_tree` without `preparation.entriesToSummarize`. Every other
   field of these events SHALL be forwarded unchanged, and pi's own event
   object SHALL NOT be mutated. This is admissible only because these fields
   repeat session entries or messages the dashboard already receives through
   their own events or the transcript, no dashboard consumer reads them, and on
   a large session they alone exceed the gateway's frame limit.
6. **Over-cap shortening (size scoped).** A frame whose serialized size
   exceeds the bridge frame cap SHALL be handled as specified in
   `bridge-frame-size-limit`: a core `event_forward` is shortened in fixed
   stages on a copy that never mutates pi's event (image bytes and long
   strings outside `message.content` first, `message.content` last, arrays
   only at the final stage); any other over-cap frame is withheld (a
   `transcript_chunk` is refused); each is reported. Held vault characters in
   such a frame follow this exception, not exception 4. This is admissible
   only because the gateway would otherwise reject the frame and close the
   session's connection, losing that frame and every frame after it until
   reconnect. Frames at or under the cap SHALL NOT be affected.

No exception SHALL extend to any other event type, tool, message role, or field
beyond those enumerated above. Exceptions 1–5 each admit a payload that provably
has no consumer; none of them may be read as licence to drop data from which a
consumer derives state. Exception 6 is the only one that may alter data a
consumer reads, and only on frames the gateway would otherwise reject. These
exceptions qualify every bridge forwarding guarantee stated in other
capabilities, including `bridge-extension`'s "All core events forwarded".

#### Scenario: Known enriched events retain special handling
- **WHEN** a `model_select` event fires
- **THEN** the bridge SHALL enrich it with `thinkingLevel` and forward as `event_forward` (server extracts model/thinkingLevel via `extractSessionUpdates`)

#### Scenario: New pass-through events are forwarded
- **WHEN** a `tool_call` event fires from the pi extension runner
- **THEN** the bridge SHALL forward it as an `event_forward` message with `eventType: "tool_call"` and the serialized event data

#### Scenario: Excluded events are not subscribed
- **WHEN** the bridge initializes
- **THEN** it SHALL NOT subscribe to `context` or `before_provider_request` events

#### Scenario: Subagent progress ticks may be coalesced, nothing else may
- **WHEN** `Agent` progress ticks arrive at the producer's rate
- **THEN** the bridge SHALL forward every one of them, with only the subagents plugin's declared paths removed, and SHALL NOT coalesce them
- **AND** every other subscribed event type SHALL still be forwarded 1:1, subject only to the system-role message exclusion, the compaction-entry redaction, vault value redaction, boundary-payload redaction and over-cap shortening

#### Scenario: Vault redaction delays but never drops streamed text
- **WHEN** a session holds a vault value, and a tool streams output whose last update ends with the first half of that value
- **THEN** that half is not forwarded with that update
- **AND** the tool's end event carries the complete output with the value masked

#### Scenario: Held characters never cross a later event
- **WHEN** a session holds a vault value, a message stream has delayed characters, and a `tool_execution_start` event follows
- **THEN** the delayed characters are forwarded before the `tool_execution_start` event

#### Scenario: No vault values means no change
- **WHEN** a session holds no vault values
- **THEN** every subscribed event is forwarded exactly as it would be without the vault

#### Scenario: turn_end is forwarded without its boundary payload
- **WHEN** pi emits a `turn_end` whose `context` holds 150 MiB of projected entries, with `entries` drafts and two `toolResults`
- **THEN** the forwarded `turn_end` has no `context`, `entries` or `toolResults` field
- **AND** it still carries `turnIndex`, `message`, `messageEntryId`, `toolResultEntryIds`, `continue`, `outcome` and `contextUsage` unchanged

#### Scenario: Redaction never mutates pi's event
- **WHEN** the bridge forwards a `turn_end` and another extension later reads the same event object
- **THEN** that extension still sees `context`, `entries` and `toolResults`

#### Scenario: session_before_compact is forwarded without branch arrays
- **WHEN** pi emits `session_before_compact` with `branchEntries`, `preparation.messagesToSummarize` and `preparation.turnPrefixMessages`
- **THEN** the forwarded event has none of those three fields
- **AND** it still carries `reason`, `willRetry`, `customInstructions`, `preparation.firstKeptEntryId` and `preparation.tokensBefore`

#### Scenario: session_before_tree is forwarded without entries to summarize
- **WHEN** pi emits `session_before_tree` with `preparation.entriesToSummarize`
- **THEN** the forwarded event has no `preparation.entriesToSummarize`
- **AND** it still carries `preparation.targetId`, `preparation.oldLeafId` and `preparation.userWantsSummary`

#### Scenario: agent_before_settle is forwarded without its boundary payload
- **WHEN** pi emits `agent_before_settle` with `context` and `entries`
- **THEN** the forwarded event has neither field
- **AND** it still carries `continue` and `outcome`
