## Purpose

Catch-all event forwarding from the bridge extension to the dashboard server. The bridge subscribes to all pi core event types and intercepts EventBus emissions, forwarding everything as `event_forward` messages. Unknown event types render as expandable JSON cards in the dashboard client.

## Requirements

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

### Requirement: Control events handled specially and not forwarded as event_forward
The following pi core events have dedicated handlers in the bridge that produce their own protocol messages (e.g., `session_register`, disconnect). They SHALL NOT be forwarded as `event_forward` messages to avoid redundant data:

- `session_start` — triggers session registration (`session_register` protocol message), context caching, model/git info sync, and flow event wiring. Produces its own protocol flow.
- `session_switch` — updates the bridge's `sessionId` and sends a new `session_register`. The old session is implicitly replaced.
- `session_fork` — same as `session_switch`: updates `sessionId`, sends `session_register`.
- `session_shutdown` — triggers WebSocket disconnect and cleanup. No `event_forward` needed; the server detects disconnection via the WebSocket close.
- `cache_warming_decision` — a usage drain point: the handler forwards newly recorded entry usage as `usage_recorded` messages (see `token-stats-pipeline`) and returns no decision override.
- `context_with_system` — a measurement point: the handler derives the context breakdown and sends it as a `context_breakdown` message (see `context-breakdown-capture`), returns `undefined`, and never forwards the transcript.

These events are fully handled by their dedicated `pi.on()` callbacks and are excluded from both the enriched and pass-through subscription lists.

#### Scenario: session_start not forwarded as event_forward
- **WHEN** a `session_start` event fires
- **THEN** the bridge SHALL handle it via its dedicated callback (session registration) and SHALL NOT send an `event_forward` message

#### Scenario: session_shutdown not forwarded as event_forward
- **WHEN** a `session_shutdown` event fires
- **THEN** the bridge SHALL handle it via its dedicated callback (disconnect/cleanup) and SHALL NOT send an `event_forward` message

#### Scenario: cache_warming_decision not forwarded as event_forward
- **WHEN** a `cache_warming_decision` event fires
- **THEN** the bridge SHALL drain entry usage via its dedicated callback and SHALL NOT send an `event_forward` message

#### Scenario: context_with_system not forwarded as event_forward
- **WHEN** a `context_with_system` event fires
- **THEN** the bridge SHALL NOT send an `event_forward` for it
- **AND** the handler SHALL return `undefined`

### Requirement: EventBus forwarding via per-channel subscription

The bridge extension SHALL forward EventBus traffic by SUBSCRIBING to each declared channel through the host's event-subscription API, one subscription per channel, and sending an `event_forward` message from the subscription handler. The bridge SHALL NOT wrap, replace, or otherwise mutate the host's event-emit function: the host gives each extension its own event surface, so an emit-level mutation only ever observes the bridge's own emissions and never those of another extension.

Forwarding SHALL apply no core rename mapping: core SHALL NOT name any plugin channel. Subagent channels SHALL reach the bridge only through the subagents plugin bridge's `dashboard:register-event-forward` declaration, and flow channels only through the flows plugin bridge's declaration (see `flow-event-bridge`); each declaration carries its event types.

A subscribed channel that has no mapping entry SHALL be forwarded using the channel name directly as the `eventType`. The former blanket rule — that ANY unknown channel emitted by ANY extension is forwarded under its own name — SHALL NOT apply: the host's event bus offers no wildcard subscription, so only declared channels are observable. That blanket rule was in any case never satisfied for a channel emitted by another extension, so no working behavior is withdrawn. A plugin needing its own channel forwarded SHALL declare it at runtime through `dashboard:register-event-forward` (see `plugin-event-forwarding`); the core mapping above is not extended for plugin channels. An emission made by the bridge ITSELF SHALL be treated exactly like any other emitter's: forwarded exactly once when its channel is declared, and NOT forwarded when it is not. There SHALL be no separate self-emit path. Consequence of retiring the wildcard: bridge-emitted control channels that are not declared (for example `flow:run`, `flow:list-flows`, `roles:*`, `ui:*`) are no longer forwarded as `event_forward`; any consumer that needs one SHALL declare that channel through `dashboard:register-event-forward`.

NOTE: the scenario titles `Unknown custom extension event forwarded with channel name` and `Original emit always called` are retained verbatim because a MODIFIED requirement cannot retire a scenario name; their bodies below are normative and supersede the titles' wording. The scenario title `Known flow event forwarded with mapped name` is retained for the same reason; its body now describes the plugin-declared path.

#### Scenario: Known flow event forwarded with mapped name

- **GIVEN** the flows plugin bridge has declared `flow:flow-started` as `flow_started`
- **WHEN** any extension emits `flow:flow-started`
- **THEN** the bridge SHALL forward an `event_forward` with `eventType: "flow_started"` through the plugin declaration
- **AND** the core rename mapping SHALL NOT contain `flow:flow-started`

#### Scenario: Flow channel not forwarded without the plugin declaration

- **GIVEN** the flows plugin is disabled, so no flow channel is declared
- **WHEN** any extension emits `flow:flow-started`
- **THEN** the bridge SHALL NOT forward it

#### Scenario: Known subagent event forwarded with mapped name

- **GIVEN** the subagents plugin bridge has declared `subagents:created` as `subagent_created`
- **WHEN** any extension emits `subagents:created`
- **THEN** the bridge SHALL forward an `event_forward` with `eventType: "subagent_created"` through the plugin declaration
- **AND WHEN** the subagents plugin is absent
- **THEN** the bridge SHALL NOT forward it

#### Scenario: Unknown custom extension event forwarded with channel name

- **WHEN** a DECLARED channel that has no rename entry is emitted (e.g. a plugin's own `my-extension:custom-event`)
- **THEN** the bridge SHALL forward an `event_forward` whose `eventType` is the channel name
- **AND WHEN** a channel is NOT declared at all
- **THEN** the bridge SHALL NOT forward it and SHALL NOT error — an undeclared channel is unobservable, because the host bus offers no wildcard subscription

#### Scenario: Events not forwarded before session is ready

- **WHEN** an EventBus emission occurs before the session is ready on a plugin channel declared with delivery `live`
- **THEN** the bridge SHALL NOT forward it and SHALL NOT retain it, and the emission SHALL still reach every other subscriber unaffected
- **AND WHEN** the emission is on a plugin channel declared with delivery `latest` or `stream`
- **THEN** it SHALL be retained per that delivery mode and flushed once the session is ready
- **AND WHEN** the emission is on a subagent lifecycle channel
- **THEN** it SHALL be retained by the subagents plugin's grouped `latest` declaration, newest per agent, and flushed once the session is ready

#### Scenario: Original emit always called

- **WHEN** any extension emits a declared channel, including when forwarding that emission fails
- **THEN** the host's emit path SHALL be unaffected — the bridge never replaces it — so every other subscriber of that channel SHALL still receive the emission and the emitting extension SHALL observe no error

#### Scenario: The bridge's own emissions are forwarded once

- **WHEN** the bridge itself emits a declared channel
- **THEN** exactly one `event_forward` SHALL be sent for it

### Requirement: EventBus subscriptions established once at extension init

EventBus forwarding subscriptions for core-declared channels SHALL be established once per bridge instance at extension init, and a subscription for a plugin-declared channel SHALL be established once when that channel is first declared to that bridge instance. Subscriptions SHALL survive until that bridge instance is superseded or torn down. The not-ready guard SHALL prevent premature forwarding, so subscriptions MAY be established before the session is ready.

On teardown or reload the bridge SHALL release its own subscriptions, including plugin-declared ones, and SHALL NOT restore or otherwise write back any host emit function — it never replaced one.

NOTE: the scenario titles `Intercept installed at init` and `Cleanup restores original emit` are retained verbatim because a MODIFIED requirement cannot retire a scenario name; their bodies below are normative and describe subscriptions, not an intercept.

#### Scenario: Intercept installed at init

- **WHEN** the bridge extension loads
- **THEN** it SHALL subscribe to each core-declared channel exactly once, and a second wiring pass SHALL NOT produce duplicate `event_forward` messages for a single emission

#### Scenario: Plugin-declared channel subscribed once on declaration

- **WHEN** a plugin declares a channel and later re-declares it after a `dashboard:bridge-ready`
- **THEN** the bridge SHALL hold exactly one subscription for that channel

#### Scenario: Cleanup restores original emit

- **WHEN** the bridge extension reloads or shuts down
- **THEN** its EventBus subscriptions, core and plugin-declared, SHALL be released
- **AND** no host emit function SHALL be reassigned as part of cleanup — there is nothing to restore, because nothing was replaced

### Requirement: Foreign-extension EventBus events are forwarded live

An EventBus event emitted by an extension OTHER than the bridge extension SHALL be forwarded to the dashboard server as an `event_forward` message while the emitting work is still in progress, without depending on session replay or on any persisted transcript record. This SHALL hold for every subscribed channel, in particular the flow channels emitted by the flows engine and the subagent channels emitted by the subagents extension, each once its owning plugin has declared it.

Forwarding SHALL NOT depend on the bridge being the emitter, and SHALL NOT depend on mutating any function the host exposes to the bridge, because the host gives every extension its own event surface: a mutation applied to the bridge's surface is invisible to other extensions.

#### Scenario: Flow completion emitted by the flows extension is forwarded live

- **GIVEN** a live session in which the flows extension runs a flow to completion
- **WHEN** the flows extension emits its flow-complete channel
- **THEN** the bridge SHALL send an `event_forward` with `eventType: "flow_complete"` for that session before the session ends
- **AND** a server-side subscriber SHALL observe that event without any session replay or cold hydration having occurred.

#### Scenario: Subagent lifecycle emitted by the subagents extension is forwarded live

- **GIVEN** a live session in which the subagents extension starts and completes a subagent
- **WHEN** the subagents extension emits its subagent channels
- **THEN** the bridge SHALL forward each as an `event_forward` with the `subagent_*` event type the subagents plugin declared, subject to that declaration's not-ready retention.

#### Scenario: Persisted-transcript replay is not the delivery path

- **GIVEN** a headless session that never reconnects and is never cold-hydrated
- **WHEN** a flow completes in that session
- **THEN** the forwarded `flow_complete` SHALL still have been delivered live
- **AND** correctness SHALL NOT rely on the flows engine's persisted transcript records.

### Requirement: Forwarded EventBus channels are an explicit declared set

The set of EventBus channels the bridge forwards SHALL be an explicit declared list: the channels declared at runtime by plugin bridges through `dashboard:register-event-forward`. Core SHALL declare no plugin channel; `subagents:*` and `flow:*` channels SHALL enter the set only through their plugins' declarations. Every accepted plugin declaration SHALL be subscribed, so no declared channel can be silently unforwarded. A channel that is not declared SHALL NOT be forwarded.

#### Scenario: Every mapped channel is subscribed

- **WHEN** the bridge finishes wiring EventBus forwarding for a ready session
- **THEN** for every accepted plugin-declared channel there SHALL be an active subscription that forwards that channel.

#### Scenario: A channel added to the mapping is forwarded without further wiring

- **WHEN** a plugin adds a new channel/event-type pair to its declaration
- **THEN** that channel SHALL be forwarded with the declared event type, with no additional per-channel wiring required.

#### Scenario: A plugin-declared channel is forwarded without core edits

- **WHEN** a plugin bridge declares a channel that is not in the core mapping
- **THEN** that channel SHALL be forwarded with its declared event type, and no core source file SHALL name the channel.

#### Scenario: An undeclared channel is not forwarded

- **WHEN** an extension emits a channel that no plugin declared
- **THEN** the bridge SHALL NOT forward it and SHALL NOT error.

#### Scenario: Core mapping holds only subagent channels

- **WHEN** core bridge sources are inspected
- **THEN** they SHALL contain no channel rename mapping
- **AND** no `subagents:` or `flow:` channel name

### Requirement: pi 0.86 system-role messages are not forwarded

The bridge SHALL NOT forward `message_start` or `message_end` events whose
`message.role === "system"` as `event_forward` messages. pi >= 0.86.0 emits such
messages for the transcript-backed system prompt and tool loadout (first request
of a session, and every later prompt/tool patch); they carry every prompt section
and the full tool declaration list, no assistant content, and the dashboard has
no consumer for them.

The exclusion SHALL NOT be version-gated: pi < 0.86 never emits the role, so the
check is inert there.

The exclusion SHALL apply to the message role only. It SHALL NOT change which
event types are subscribed, and `message_start` / `message_end` for every other
role SHALL remain forwarded.

The exclusion SHALL NOT weaken the bridge's parked-snapshot ordering guarantee:
a parked update snapshot is flushed at handler entry for every non-`message_update`
event, and a dropped system message SHALL be subject to that same entry-level
flush rather than bypassing it.

#### Scenario: System message_start and message_end are dropped
- **WHEN** pi emits `message_start` then `message_end` with
  `message.role === "system"`
- **THEN** the bridge SHALL send no `event_forward` for either

#### Scenario: A parked snapshot is not stranded by a dropped system message
- **GIVEN** an update snapshot for a previous message identity is parked in the
  coalescer
- **WHEN** pi emits `message_start` with `message.role === "system"`
- **THEN** the parked snapshot SHALL still reach the wire, in order, ahead of
  any later forwarded event
- **AND** no `event_forward` SHALL be sent for the system message itself

#### Scenario: Assistant messages after a system message still forward
- **GIVEN** a `role:"system"` pair was just dropped
- **WHEN** pi emits `message_start` / `message_end` with
  `message.role === "assistant"`
- **THEN** both SHALL be forwarded as before

#### Scenario: Custom message handling is unchanged
- **WHEN** pi emits `message_start` with `message.role === "custom"`
- **THEN** the barrier SHALL still run before the custom early-return
  (existing behaviour preserved)

### Requirement: session_compact is forwarded without compactionEntry

The bridge SHALL forward `session_compact` events with the `compactionEntry`
field omitted. That field carries the prompt/tool `systemMessage` checkpoint and
the compaction `summary`, neither of which any dashboard consumer reads.

Every other field on the event SHALL be preserved, so that compaction rendering
and metadata extraction are unaffected: the client derives the compaction
divider from the event's presence and its badge from `reason`, `willRetry` and
`estimatedPostCompactionTokens`; the server uses the event only to clear the
`compacting` status flag.

The redaction SHALL NOT mutate the event object pi supplies. pi delivers the
same event object to every subscribed extension, so the bridge SHALL forward a
copy with the field omitted and leave the original intact.

The redaction SHALL NOT change the existing live-versus-replay parity contract.
Parity for a compaction boundary is defined on event type, position and
timestamp, and replay metadata need not match a live event's metadata; this
requirement removes a live-only payload and leaves that contract unchanged.

#### Scenario: compactionEntry is stripped from the forwarded event
- **WHEN** pi emits `session_compact` carrying a `compactionEntry` with a
  `systemMessage` and a `summary`
- **THEN** the bridge SHALL forward a `session_compact` event
- **AND** the forwarded payload SHALL NOT contain a `compactionEntry` field
- **AND** the forwarded payload SHALL contain no substring of the
  `systemMessage` or the `summary`

#### Scenario: Consumer-visible compaction fields survive redaction
- **WHEN** pi emits `session_compact` with `reason: "threshold"` and
  `willRetry: false`
- **THEN** the forwarded payload SHALL still carry `reason` and `willRetry`
- **AND** the client SHALL still render the compaction divider
- **AND** the server SHALL still clear the `compacting` status flag

#### Scenario: A compaction event with no entry is unaffected
- **WHEN** pi emits `session_compact` with no `compactionEntry` field
- **THEN** the bridge SHALL forward it unchanged apart from the absent field

#### Scenario: pi's event object is not mutated by the redaction
- **GIVEN** another extension is also subscribed to `session_compact`
- **WHEN** the bridge redacts the event for forwarding
- **THEN** the event object pi supplied SHALL still carry its `compactionEntry`
- **AND** the other extension SHALL observe the field unchanged

### Requirement: RPC probe channels are kept out of the core forwarding map

An RPC probe channel is one whose emitter passes a mutable object for handlers to fill with a result. Such a channel SHALL NOT be added to the core EventBus rename mapping, to the bridge's merged `EVENT_BUS_MAP`, or to any extra map the bridge passes to its forwarding wiring. Plugin declarations stay governed by `plugin-event-forwarding`. The core alias sub-event `model:expand-alias` is a probe channel. The `roles:*` probe channels are handled by the roles plugin bridge entry, not core, and SHALL still never be forwarded. The removed `role:resolve-model` alias is no longer a channel.

#### Scenario: A probe channel is never a mapping entry
- **WHEN** a channel is added to the core mapping
- **THEN** it SHALL NOT be an RPC probe channel, because "A channel added to the mapping is forwarded without further wiring" would forward it

#### Scenario: Known probe channels are absent from the core forwarded set
- **WHEN** the core forwarded channel set is computed
- **THEN** it SHALL contain none of `flow:list-flows`, `flow:get-agents`, `models:get-available`, `model:resolve`, `model:expand-alias`, `model:alias-providers`, `model:alias-defaults`, `roles:get-all`, `roles:set`, `roles:remove`, `roles:preset-load`, `roles:preset-save`, `roles:preset-delete`, `ui:list-modules`
- **AND** the merged map including the roles plugin's declarations SHALL contain none of them either

#### Scenario: Probe emitted by the bridge itself is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected, and a synchronous handler fills the probe (e.g. sets `probe.flows`)
- **WHEN** `flow:list-flows` is emitted with a probe object through the bridge's facade
- **THEN** no `event_forward` SHALL be sent for it
- **AND** the probe SHALL carry the handler's result
- **AND** a mapped channel such as `subagents:created` emitted on the same wiring SHALL still be forwarded

#### Scenario: Probe emitted by a foreign extension is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected, and the roles plugin bridge entry's synchronous handler fills the probe
- **WHEN** another extension emits `roles:get-all` with a probe object through its own facade
- **THEN** no `event_forward` SHALL be sent for it
- **AND** the probe SHALL carry the handler's result

#### Scenario: Alias sub-event is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected
- **WHEN** core `model:resolve` emits `model:expand-alias` with a probe object and a provider fills `probe.literal`
- **THEN** no `event_forward` SHALL be sent for `model:expand-alias`
- **AND** the probe SHALL carry the provider's literal
