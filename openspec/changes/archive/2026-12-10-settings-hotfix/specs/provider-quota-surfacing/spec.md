## MODIFIED Requirements

### Requirement: Retry SHALL be configurable, off by default, bounded, with an honest schedule preview
Retry SHALL be governed by `plugins.quota.retry.{enabled,maxAttempts,baseDelayMs,maxDelayMs}`,
defaulting to disabled and turned on by neither migration nor upgrade.
`maxAttempts` SHALL mean retries AFTER the initial attempt (`0` disables retry),
matching the shell's retry-settings semantics. Every numeric field SHALL be
schema-bounded and clamped to a safe value on read, so a malformed persisted
config can never drive an unbounded wait or a timer overflow. The settings
section SHALL present the retry controls with the shared settings field kit
inside a "Retries" settings group: a labelled switch for `retry.enabled`, and
number fields for `maxAttempts`, `baseDelayMs` and `maxDelayMs` whose units appear
as unit chips (e.g. "ms") and whose allowed ranges appear in the hint — never in
the label text. The number fields SHALL be disabled while retries are off. The
section SHALL display the backoff sequence and the TOTAL wall-clock time the
retries will consume — the between-attempt sleeps PLUS each attempt's request
timeout — before a provider is marked unavailable, as one muted summary line (not an info-tone notice) with
text at 12 px or larger. Saving the settings SHALL preserve the retry
configuration alongside the existing enablement fields.

#### Scenario: Retry defaults off
- **WHEN** the plugin is enabled but no retry config was ever set
- **THEN** retry SHALL be disabled and the server SHALL make exactly one attempt
  per enabled provider

#### Scenario: Schedule preview states the real total
- **WHEN** the user sets `maxAttempts` and `baseDelayMs` in the settings
- **THEN** the preview SHALL render the backoff sequence and a total that
  INCLUDES the per-attempt request timeout, so the stated cost equals the
  worst-case wall-clock wait
- **AND** the preview (testid `quota-retry-preview`) SHALL be a muted summary line, not an info notice, whose text is at least 12 px

#### Scenario: Retry fields disabled while retries are off
- **WHEN** the retry switch (testid `quota-retry-enabled`) is off
- **THEN** the Max retries, First wait and Longest wait number fields SHALL be disabled and no schedule preview SHALL render

#### Scenario: Units and ranges live in chips and hints
- **WHEN** the retry fields render
- **THEN** the delay fields SHALL show a "ms" unit chip and a hint stating the allowed range
- **AND** no label SHALL contain "(ms)"

#### Scenario: Malformed config is clamped, not obeyed
- **WHEN** the persisted retry config carries an out-of-range value (e.g. a
  negative or overflow-scale delay)
- **THEN** the server SHALL clamp it to the schema bound before any arithmetic
  or timer use and SHALL NOT produce an unbounded wait

#### Scenario: Saving provider toggles preserves retry
- **WHEN** the user changes a per-provider toggle and saves while a retry config
  exists
- **THEN** the persisted config SHALL retain the retry settings and SHALL NOT
  erase them
