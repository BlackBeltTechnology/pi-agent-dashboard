# Spec Delta

## ADDED Requirements

### Requirement: Quota fetch failures SHALL be logged on state change only
The server SHALL log a provider's quota failure when the provider first fails or its failure reason changes, and SHALL log once when it recovers. Unchanged failures SHALL add no line. Disabling a provider SHALL clear its remembered state. Lines SHALL carry only the provider id and failure kind.

#### Scenario: Repeated identical failure
- **WHEN** quota is computed repeatedly and a provider fails with the same reason each time
- **THEN** exactly one line SHALL be logged for that provider

#### Scenario: Reason changes
- **WHEN** a provider's failure reason changes
- **THEN** one new line SHALL be logged with the new reason

#### Scenario: Recovery then new failure
- **WHEN** a failing provider succeeds and later fails again
- **THEN** one recovery line and one new failure line SHALL be logged

#### Scenario: A throwing fetcher
- **WHEN** a provider's fetcher throws on every computation
- **THEN** the throw SHALL be logged once, without the error object
