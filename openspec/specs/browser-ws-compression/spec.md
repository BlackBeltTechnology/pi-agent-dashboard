# browser-ws-compression Specification

## Purpose
Reduces bytes sent on the browser WebSocket through negotiated per-message compression, without weakening delivery order or back-pressure bounds.

## Requirements

### Requirement: The browser socket SHALL accept per-message compression

When a client offers `permessage-deflate`, the server SHALL accept it with no context takeover in both directions. A client that does not offer it SHALL connect and work uncompressed.

#### Scenario: Supporting client

- **WHEN** a client offers the extension
- **THEN** the handshake SHALL accept it with no context takeover for both sides

#### Scenario: Client without the extension

- **WHEN** a client does not offer it
- **THEN** the connection SHALL succeed and messages SHALL arrive uncompressed

### Requirement: Only large messages SHALL be compressed

The server SHALL compress an outgoing message of 16 KB or more on a negotiated connection, and SHALL send a smaller one uncompressed.

#### Scenario: Small and large message

- **WHEN** a 1 KB and a 64 KB message are sent on a negotiated connection
- **THEN** only the 64 KB message SHALL be compressed on the wire
- **AND** the client SHALL decode both to the original content

### Requirement: Compression SHALL preserve order and back-pressure bounds

Messages SHALL arrive in send order. Bytes waiting for compression SHALL count toward the configured send-buffer limit. Session replays that share a connection SHALL be paced against that shared buffer, so that a client that keeps reading loses no replay batch.

#### Scenario: Small message after a large one

- **WHEN** a large message is followed at once by a small one
- **THEN** the client SHALL receive the large one first

#### Scenario: Slow consumer

- **WHEN** a negotiated client stops reading while frames keep coming
- **THEN** the server SHALL shed or defer frames at the configured send-buffer limit as it does without compression

#### Scenario: Many sessions opened at once

- **WHEN** a reading client opens 12 sessions with large histories at the same time, with or without compression
- **THEN** every replay batch SHALL arrive and no frame SHALL be shed
