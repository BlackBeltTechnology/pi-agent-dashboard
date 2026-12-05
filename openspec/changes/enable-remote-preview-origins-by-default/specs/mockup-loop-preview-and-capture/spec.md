## ADDED Requirements

### Requirement: The serve tool SHALL announce a started server to the host

The `serve_mockup` tool SHALL emit the package event `mockup:served` with `{kind:"mockup", port, path, pending?, signal}` once the server is listening and wait at most 2 seconds for a listener's `pending` answer. It SHALL name no host. The result SHALL give `localhost` only as "this machine only" when a host answered, and otherwise say that `localhost` is machine-local, the LAN URL depends on the current address, and a remote viewer needs the host's own preview facility.

#### Scenario: Host answers
- **GIVEN** a listener sets `pending` to `{shown:"canvas"}`
- **WHEN** `serve_mockup` starts a server
- **THEN** the result says the page is shown by the host and labels the localhost URL "this machine only"

#### Scenario: First listener wins and silence does not wait
- **GIVEN** two listeners, the second sees `pending` already set
- **WHEN** the event is emitted
- **THEN** the first answer is used; with no listener the tool does not wait; a malformed answer counts as unanswered

#### Scenario: No host answers
- **WHEN** `serve_mockup` starts a server and no listener answers
- **THEN** the result says the URL is local to this machine and a remote viewer needs the host's preview facility
- **AND** it names no host-specific tool
