## MODIFIED Requirements

### Requirement: In-process title generation via the naming model role

The bridge SHALL generate the title by calling the **naming model** in-process using pi-ai's `streamSimple` and the model registry's credential resolution, with a bounded transcript window and an output cap that leaves headroom for reasoning tokens.

The naming model SHALL be selected from a list of alias refs, tried in order through the session's alias-expansion sub-event (`model:expand-alias`) with no registry lookup, exactly like today's selection; the first configured ref that EXPANDS to a literal SHALL be used. The title SHALL then be generated from that literal as today, so a selected literal whose model is not registered SHALL still hard-stop as today. The list SHALL be the optional `namingModelRefs` config override when set, else the alias provider's default refs for purpose `naming` (the synchronous `model:alias-defaults` bus probe); the roles plugin supplies `@naming` then `@fast`, and nothing SHALL be seeded into config. So with the roles plugin enabled and no override the naming model is the `naming` role, falling back to the `fast` role when `naming` is unassigned or absent, exactly as before this change. When NO ref in the list expands the bridge SHALL hard-stop, and that error SHALL name every ref consulted; the stop text SHALL be built from the list and SHALL embed each ref's provider `reason` string joined by `; `, so with the provider's default list and the roles plugin enabled the full `auto_name_error` text SHALL be identical to the text before this change (`auto-naming stopped: neither the @naming role nor the @fast role is configured (role 'naming' not configured yet; role 'fast' not configured yet)`). When the list is empty (no alias provider answered the defaults probe and no override is set, i.e. the roles plugin disabled), the bridge SHALL NOT name the session and SHALL stop with a reason saying no naming model is configured. When the list is non-empty only through the override and no alias provider is registered, every ref SHALL fail with the generic no-provider reason, the bridge SHALL NOT name the session, and the stop reason SHALL carry that generic reason. The bridge SHALL NOT hard-code the refs it consults.

The output cap SHALL be ADAPTIVE: **1024** tokens on a session's first attempt, and **2048** tokens on any attempt made after that session has recorded a `starved` verdict. A non-normative "large enough" is insufficient — measurements show 512 tokens fully consumed by reasoning, while a successful run consumed 724 reasoning tokens.

The cap is a CEILING, not a charge: a non-reasoning model SHALL continue to bill only the few tokens a title costs, so the escalation costs nothing on the common path. The bridge SHALL NOT attempt to disable reasoning at the request level, because the `streamSimple` options surface does not accept an "off" thinking level.

Credential resolution SHALL treat `ModelRegistry.getApiKeyAndHeaders()` as returning `ProviderHeaders` whose values are `string | null`, where a `null` value is a header-DELETION marker rather than an absent header. The bridge SHALL forward those markers to pi-ai unchanged and SHALL NOT coerce them to strings, drop them, or stringify them as `"null"`.

#### Scenario: Resolve the naming model role

- **GIVEN** the roles plugin is enabled, `namingModelRefs` is absent, and the provider's `naming` defaults are `@naming`, `@fast`
- **WHEN** a naming attempt proceeds past the pre-filter
- **AND** the `naming` role has an assigned model
- **THEN** the bridge SHALL select `@naming` by expanding it through `model:expand-alias`, with no registry lookup
- **AND** the resulting model reference SHALL equal the pre-change resolution of `@naming`

#### Scenario: Fall back to the fast role

- **GIVEN** the roles plugin is enabled, `namingModelRefs` is absent, and the provider's `naming` defaults are `@naming`, `@fast`
- **WHEN** a naming attempt proceeds past the pre-filter
- **AND** the `naming` role is unassigned or absent
- **THEN** the bridge SHALL select `@fast` by expanding it through `model:expand-alias`
- **AND** the resulting model reference SHALL equal the pre-change resolution

#### Scenario: Neither naming nor fast configured

- **GIVEN** the roles plugin is enabled, `namingModelRefs` is absent, and the provider's `naming` defaults are `@naming`, `@fast`
- **WHEN** a naming attempt proceeds past the pre-filter
- **AND** neither the `naming` role nor the `fast` role has an assigned model
- **THEN** the bridge SHALL stop naming permanently for the session
- **AND** SHALL emit a one-shot `auto_name_error` whose full text is unchanged from before this change, `auto-naming stopped: neither the @naming role nor the @fast role is configured (role 'naming' not configured yet; role 'fast' not configured yet)`, built from the list and the provider's `reason` strings

#### Scenario: No naming refs configured

- **GIVEN** the roles plugin is not enabled, so no provider answers the defaults probe, and `namingModelRefs` is absent
- **WHEN** a naming attempt proceeds past the pre-filter
- **THEN** the bridge SHALL NOT call a model or name the session
- **AND** SHALL stop naming for the session with a one-shot `auto_name_error` whose reason says no naming model is configured

#### Scenario: No alias provider

- **GIVEN** `namingModelRefs` is `["@naming", "@fast"]` and the roles plugin is not enabled, so no alias provider is registered
- **WHEN** a naming attempt proceeds past the pre-filter
- **THEN** the bridge SHALL NOT call a model or name the session
- **AND** SHALL emit a one-shot `auto_name_error` whose reason carries the generic no-provider error and names no plugin

#### Scenario: Override list wins over provider defaults

- **GIVEN** the roles plugin is enabled and `namingModelRefs` is `["@coding"]`
- **WHEN** a naming attempt proceeds past the pre-filter
- **THEN** the bridge SHALL expand only `@coding` through the alias seam and SHALL NOT consult the provider's defaults

#### Scenario: Expanded but unregistered model still hard-stops

- **GIVEN** `@naming` expands to a literal whose model is not in the registry
- **WHEN** a naming attempt proceeds past the pre-filter
- **THEN** the bridge SHALL select `@naming` without trying `@fast`
- **AND** it SHALL hard-stop on the unregistered model with the same text as before this change

#### Scenario: First attempt uses the base cap

- **WHEN** the bridge makes a session's first naming attempt
- **THEN** the requested output cap SHALL be 1024 tokens
- **AND** the request SHALL NOT carry any attempt to set an "off" thinking level

#### Scenario: A starved verdict escalates the cap

- **GIVEN** a session whose previous attempt yielded a `starved` verdict
- **WHEN** the bridge makes a further naming attempt
- **THEN** the requested output cap SHALL be 2048 tokens

#### Scenario: A non-starved verdict does not escalate the cap

- **GIVEN** a session whose previous attempt yielded a `waiting` verdict on an untruncated stream
- **WHEN** the bridge makes a further naming attempt
- **THEN** the requested output cap SHALL remain 1024 tokens

#### Scenario: Bounded transcript window

- **WHEN** the bridge builds the model input
- **THEN** it sends at most one user message slice plus at most one assistant reply slice, and never the full history
- **AND** the user slice SHALL be truncated to 200 characters and the assistant slice to 2000 characters, exactly as before this change

#### Scenario: The window selects the latest substantive turn

- **WHEN** the bridge builds the transcript window
- **THEN** it SHALL select the most recent user entry carrying non-empty text, skipping tool-result-only entries
- **AND** it SHALL pair that entry with the assistant reply of the same turn

#### Scenario: The transcript window advances with the conversation

- **GIVEN** a session whose first naming attempt did not produce a title
- **WHEN** a later terminal turn triggers another attempt
- **THEN** the transcript window SHALL be built from the latest turn rather than permanently from the first
- **AND** the request SHALL NOT be byte-identical to the previous attempt's request merely because the session started the same way

#### Scenario: The pre-filter reads the same advancing window

- **GIVEN** a session whose first user message is a trivial greeting
- **WHEN** a later terminal turn carries a substantive message
- **THEN** the pre-filter SHALL evaluate the advancing window
- **AND** the session SHALL NOT be skipped forever on the strength of its opening message

#### Scenario: Advancing the window does not widen what leaves the process

- **WHEN** the window advances to a later turn
- **THEN** the number of slices sent SHALL remain at most two
- **AND** the per-slice character bounds SHALL remain 200 for the user slice and 2000 for the assistant slice

#### Scenario: Null header markers are forwarded unchanged

- **WHEN** `getApiKeyAndHeaders()` returns a headers map containing an entry whose value is `null`
- **THEN** the bridge SHALL pass that entry through to the pi-ai request unchanged
- **AND** it SHALL NOT emit the literal string `"null"` as a header value

#### Scenario: A null-only header map counts as empty

- **WHEN** `getApiKeyAndHeaders()` returns a headers map whose every value is `null`
- **THEN** the bridge's non-empty-headers check SHALL treat that map as carrying no usable headers
- **AND** it SHALL NOT be satisfied merely because the map has a non-zero key count

#### Scenario: Done-event text fallback

- **WHEN** the stream reaches the `done` event with stop reason `stop` and no `text_delta` text has accumulated
- **THEN** the bridge collects the title from the final message's text content parts (`collectText(ev.message)`)

#### Scenario: Model invocation

- **WHEN** credentials resolve for the naming model reference
- **THEN** the bridge calls `streamSimple` with the summarizer system prompt and the transcript as a single user message
- **AND** it accumulates the raw title from streamed `text_delta` events

#### Scenario: The stop reason is carried out of the model call

- **WHEN** the model call completes
- **THEN** the generation result SHALL carry the stream's normalized stop reason alongside any text
- **AND** the reason SHALL be read from the `done` event's `reason` field

