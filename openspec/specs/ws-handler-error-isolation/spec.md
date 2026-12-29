# ws-handler-error-isolation Specification

## Purpose
A message handler that throws, in the pi gateway or in the browser, is reported and contained: the failure is visible in a log without exposing message content, and later frames and handlers still run.

## Requirements

### Requirement: The pi gateway reports handler errors

The pi gateway SHALL ignore a frame that is not a JSON object without logging. When handling a parsed frame throws, it SHALL log the message type, the session id, the error name and its stack locations, at most once per message type per 5 seconds with the number of suppressed errors. It SHALL NOT log the payload or the error message, which can quote the payload. It SHALL keep the connection open and process the following frames.

#### Scenario: An event handler throws repeatedly

- **WHEN** handling two `event_forward` frames in a row throws, and a `commands_list` follows
- **THEN** one error line naming `event_forward` and the session SHALL be logged
- **AND** the `commands_list` SHALL be handled

#### Scenario: The error quotes the frame

- **WHEN** handling a frame throws an error whose message contains frame content
- **THEN** the log line SHALL name the error type and code location, and SHALL NOT contain that content

### Requirement: Browser message handlers are isolated

When one of the browser's message handlers throws, the client SHALL log the message type and error, and SHALL still pass the message to the remaining handlers.

#### Scenario: The first handler throws

- **GIVEN** two registered message handlers, the first of which throws
- **WHEN** a frame arrives
- **THEN** the second handler SHALL receive it and the error SHALL be logged
