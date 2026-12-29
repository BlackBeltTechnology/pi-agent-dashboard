## ADDED Requirements

### Requirement: The pi gateway reports handler errors

The pi gateway SHALL ignore a frame that is not valid JSON without logging. When handling a parsed frame throws, it SHALL log the message type, the session id and the error, at most once per message type per 5 seconds with the number of suppressed errors, and never the payload. It SHALL keep the connection open and process the following frames.

#### Scenario: An event handler throws repeatedly

- **WHEN** handling two `event_forward` frames in a row throws, and a `commands_list` follows
- **THEN** one error line naming `event_forward` and the session SHALL be logged
- **AND** the `commands_list` SHALL be handled

### Requirement: Browser message handlers are isolated

When one of the browser's message handlers throws, the client SHALL log the message type and error, and SHALL still pass the message to the remaining handlers.

#### Scenario: The first handler throws

- **GIVEN** two registered message handlers, the first of which throws
- **WHEN** a frame arrives
- **THEN** the second handler SHALL receive it and the error SHALL be logged
