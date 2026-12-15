# Spec Delta

## MODIFIED Requirements

### Requirement: Per-session event publish and subscription

The event store SHALL let the shell publish events for a session and SHALL let subscribers be notified when a session's events change. When the published event is a `message_end` for an assistant message, the store SHALL also remove each non-thinking `message_update` of that message whose next non-thinking event is another non-thinking `message_update`.

#### Scenario: Publishing a single event extends the array and notifies

- **WHEN** `publishSessionEvent(sessionId, event)` is called with an event that is not an assistant `message_end`
- **THEN** `getSessionEvents(sessionId)` returns an array containing the previously stored events followed by the new event
- **AND** every callback registered via `subscribeSessionEvents(sessionId, cb)` is invoked with no arguments

#### Scenario: Publishing a message end collapses that message

- **GIVEN** stored events holding `message_start`, many text `message_update` events and thinking updates for assistant message M
- **WHEN** `publishSessionEvent(sessionId, event)` is called with the `message_end` for M
- **THEN** `getSessionEvents(sessionId)` returns the previously stored events without M's superseded text updates, followed by the `message_end`
- **AND** M's thinking updates and the last text update before any non-update event are kept
- **AND** every subscriber is notified exactly once

#### Scenario: Subscribing and unsubscribing

- **WHEN** `subscribeSessionEvents(sessionId, cb)` is called
- **THEN** it returns an unsubscribe function
- **AND** invoking the unsubscribe function removes `cb` so it is no longer notified for that session

#### Scenario: Notify with no subscribers is a no-op

- **WHEN** `publishSessionEvent(sessionId, event)` or `clearSessionEvents(sessionId)` runs for a session that has no registered subscribers
- **THEN** no callback is invoked and no error is thrown

### Requirement: Batch event publish

The event store SHALL support publishing a batch of events in a single array rebuild and a single notification, and SHALL treat an empty batch as a no-op. Every assistant `message_end` in a batch SHALL collapse its message as a single publish does.

#### Scenario: Batch publish appends all events with one notification

- **WHEN** `publishSessionEvents(sessionId, newEvents)` is called with a non-empty array that contains no assistant `message_end`
- **THEN** `getSessionEvents(sessionId)` returns the previous events followed by all of `newEvents`
- **AND** subscribers are notified exactly once for the whole batch

#### Scenario: A batch with a message end collapses

- **GIVEN** stored live text updates for message M
- **WHEN** `publishSessionEvents(sessionId, newEvents)` is called with a delta replay batch holding M's `message_end`
- **THEN** only the last of M's adjacent text updates remains in the stored events
- **AND** subscribers are notified exactly once

#### Scenario: Empty batch preserves the stable reference

- **WHEN** `publishSessionEvents(sessionId, [])` is called with an empty array
- **THEN** the stored array reference is unchanged
- **AND** no subscriber is notified
