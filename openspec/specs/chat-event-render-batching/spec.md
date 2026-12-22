# chat-event-render-batching

## Purpose

Coalesce bursts of live forwarded session events into a single per-frame state application so a burst of N events produces at most one React render pass instead of N, while preserving event order, final state, per-event side effects, and the existing replay path.

## Requirements

### Requirement: Live event bursts coalesce into per-frame state application

Live forwarded session events (`event` messages) arriving over the WebSocket SHALL be queued and applied in a single state update per animation frame (or equivalent flush when the tab is hidden), so that a burst of N events produces at most one `setSessionStates` application and one React render pass instead of N. The plugin event mirror SHALL receive the queued events in the same flush, as one batch per session.

#### Scenario: Burst produces one render

- **WHEN** multiple `event` messages for the same session arrive within one frame interval
- **THEN** the client SHALL apply them in one state update (folding each event through the reducer) and the chat view SHALL re-render at most once for that frame

#### Scenario: Coalescing preserves event order and final state

- **WHEN** a queued batch of events is flushed
- **THEN** events SHALL be folded in ascending sequence order and the resulting `SessionState` SHALL be byte-identical to applying the same events one-by-one

#### Scenario: Per-event side effects still fire

- **WHEN** an event inside a coalesced batch carries a side effect (e.g. an interactive `ask_user` request or a seq-tracking update)
- **THEN** that side effect SHALL still be triggered exactly as it would have been under per-event application

#### Scenario: Plugin mirror receives one batch per frame

- **WHEN** 200 `event` messages for one session arrive within one frame interval
- **THEN** subscribers of that session's plugin event store SHALL be notified exactly once, after the flush
- **AND** the stored events SHALL equal those produced by publishing the 200 events one-by-one, including snapshot collapse at each assistant `message_end`

#### Scenario: A non-event message drains the queue first

- **GIVEN** queued live events that are not yet flushed
- **WHEN** a message of any other type arrives
- **THEN** the queued events SHALL reach the session state and the plugin event store before that message is applied

#### Scenario: Hidden tab still applies events

- **WHEN** events arrive while the tab is backgrounded (animation frames throttled or suspended)
- **THEN** the queue SHALL still flush via a non-rAF fallback so session state stays current and no event is delayed indefinitely

#### Scenario: Tab hidden while a frame is pending

- **GIVEN** a flush is scheduled for the next animation frame
- **WHEN** the tab becomes hidden before that frame runs
- **THEN** the queue SHALL be flushed without waiting for the tab to become visible

#### Scenario: Replay path unchanged

- **WHEN** history is delivered via the replay path (`event_replay` batches)
- **THEN** the existing replay batching behavior SHALL remain unchanged by live-event coalescing
