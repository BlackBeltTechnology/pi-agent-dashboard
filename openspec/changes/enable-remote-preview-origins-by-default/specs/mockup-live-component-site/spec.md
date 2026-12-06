## ADDED Requirements

### Requirement: The serve tool SHALL announce a started site to the host

The `serve_mock_site` tool SHALL emit the package event `mockup:served` with `{kind:"mock-site", port, path, pending?, signal}` once the site is ready and wait at most 2 seconds for a listener's `pending` answer. It SHALL name no host. The result SHALL give `localhost` only as "this machine only" when a host answered, and otherwise say that `localhost` is machine-local and a remote viewer needs the host's own preview facility.

#### Scenario: Host answers
- **GIVEN** a listener sets `pending` to `{shown:"canvas"}`
- **WHEN** `serve_mock_site{}` succeeds
- **THEN** the result says the site is shown by the host and labels the localhost URL "this machine only"

#### Scenario: First listener wins and silence does not wait
- **GIVEN** two listeners, the second sees `pending` already set
- **WHEN** the event is emitted
- **THEN** the first answer is used and the second does not overwrite it; with no listener the tool does not wait; a malformed answer counts as unanswered

#### Scenario: No host answers
- **WHEN** `serve_mock_site{}` succeeds and no listener answers
- **THEN** the result does not wait and says the localhost URL is local to this machine and names no host-specific tool

### Requirement: The mock site SHALL never take a tier-3 pool port

`serve_mock_site` SHALL refuse any port in the effective tier-3 range: the configured `portPool`, or the built-in default `18600-18699` when none is configured; none when it is `"off"` or invalid (tier 3 is then disabled server-side).

#### Scenario: Default pool port refused
- **GIVEN** the config has no `portPool`
- **WHEN** `serve_mock_site{port:18650}` runs
- **THEN** it fails with a reserved-port message and starts nothing

#### Scenario: Pool switched off frees the range
- **GIVEN** `portPool` is `"off"`
- **WHEN** `serve_mock_site{port:18650}` runs
- **THEN** the port is not refused as reserved
