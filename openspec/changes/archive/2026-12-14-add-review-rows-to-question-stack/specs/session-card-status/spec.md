# Spec Delta

## ADDED Requirements

### Requirement: Unread carries its reason and time

Whenever the server stamps or keeps a session unread on a trigger while no browser views it, it SHALL also set `unreadReason` and `unreadAt` (server epoch ms), broadcast them, and persist them across restarts and bridge re-registers. Reasons: `crash` when an `agent_end` reports an error (an error payload, or its last assistant message, skipping trailing non-assistant entries, has `stopReason` `error`); else `input` when `ask_user` is current; else `turn_end`. Bridges SHALL NOT send these fields.

#### Scenario: Turn finishes unobserved

- **GIVEN** session `A` is not viewed by any browser
- **WHEN** its turn finishes
- **THEN** `A` SHALL become unread with `unreadReason` `turn_end` and `unreadAt` equal to the server time of the stamp
- **AND** every connected browser SHALL receive `unread`, `unreadReason` and `unreadAt` in the same update

#### Scenario: Crash unobserved

- **GIVEN** session `C` is streaming and not viewed by any browser
- **WHEN** an `agent_end` arrives whose last assistant message has `stopReason` `error`, followed by a trailing tool result entry
- **THEN** `C` SHALL become unread with `unreadReason` `crash`

#### Scenario: A later trigger refreshes reason and time

- **GIVEN** session `A` is already unread with `unreadReason` `input`
- **WHEN** its next turn finishes while still not viewed
- **THEN** `unreadReason` SHALL become `turn_end` and `unreadAt` SHALL advance to the new stamp time
- **AND** the update SHALL be broadcast to every connected browser

#### Scenario: Survives a restart

- **GIVEN** session `A` is unread with `unreadReason` `crash`
- **WHEN** the server restarts and restores `A`
- **THEN** `A` SHALL still be unread with `unreadReason` `crash` and the same `unreadAt`

#### Scenario: Survives a bridge re-register

- **GIVEN** session `A` is unread with `unreadReason` `turn_end`
- **WHEN** its bridge reconnects and registers the session again
- **THEN** `A` SHALL still be unread with the same `unreadReason` and `unreadAt`, in memory and in its persisted meta

#### Scenario: Shed update is reconciled

- **GIVEN** a browser whose socket is under backpressure misses a `session_updated` that changed `unread`, `unreadReason` or `unreadAt`
- **WHEN** the server sends that browser the reconcile frame for the session
- **THEN** the frame SHALL carry the current `unread` as a boolean (`false` when never stamped) and `unreadReason` and `unreadAt` when set

#### Scenario: Viewing clears unread only

- **GIVEN** session `A` is unread with a reason and time
- **WHEN** a browser sends `session_view` for `A`
- **THEN** `unread` SHALL become false as today
- **AND** consumers SHALL ignore `unreadReason` and `unreadAt` while `unread` is not true

#### Scenario: Viewed session gets no stamp

- **GIVEN** a browser is viewing session `A`
- **WHEN** its turn finishes
- **THEN** neither `unread`, `unreadReason` nor `unreadAt` SHALL change
