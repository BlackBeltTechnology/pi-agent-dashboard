## ADDED Requirements

### Requirement: Only reads and subscriptions outlive the outbox expiry

Every queued message SHALL expire after the outbox expiry window unless its declared WebSocket tier is `observe`. A type without a declared tier SHALL expire. An action still unsent after that window SHALL NOT run on a later reconnect.

#### Scenario: A shutdown clicked during an outage

- **GIVEN** a `shutdown` queued while the socket was not open
- **WHEN** the connection returns after the expiry window
- **THEN** the `shutdown` SHALL NOT be sent

#### Scenario: A subscription queued during an outage

- **GIVEN** a `subscribe` queued while the socket was not open
- **WHEN** the connection returns after the expiry window
- **THEN** the `subscribe` SHALL be sent

### Requirement: A dropped action is reported

When a queued action other than a prompt is dropped unsent, the UI SHALL show one notice saying that the dashboard was offline and the action was not sent. Dropped reads and subscriptions SHALL NOT show a notice.

#### Scenario: Two actions expire

- **WHEN** two queued actions expire unsent
- **THEN** one notice SHALL be visible

### Requirement: Superseded connection attempts open no socket

When a server switch or a newer connection attempt supersedes asynchronous connect work, that work SHALL NOT open a socket, and frames from the socket being left SHALL NOT reach the message handlers.

#### Scenario: Server switched while a ticket is minted

- **GIVEN** a ticket request for server A is pending
- **WHEN** the user switches to server B and A's ticket then arrives
- **THEN** only a socket to B SHALL be open
