## MODIFIED Requirements

### Requirement: Built-in providers and credentials SHALL be unaffected

Metadata discovery SHALL apply only to providers defined in `providers.json#providers`
without `copyOf`; entries with `copyOf` (copies) SHALL be skipped by discovery, because a
copy takes its base's models. Built-in pi-ai providers SHALL NOT be routed through it and
SHALL retain their bundled catalog metadata, as changed only by the user's own
`models.json` block for that provider (applied as pi applies it). A built-in model SHALL
keep precedence over a same `provider/id` entry from a custom provider discovered through
`providers.json`; the provider's own `models.json` `models[]` entry with that id SHALL
replace the built-in model, as pi does.

No credential material SHALL enter the registry, the `/api/models` response, or any log
line as a result of preserving the provider response. Discovery SHALL NOT write
`models.json`; the only dashboard write to it is the explicit provider-override save (see
`provider-overrides`).

#### Scenario: Built-in model metadata is untouched

- **GIVEN** a built-in provider model such as `anthropic/claude-opus-4-8` and no `models.json` block for `anthropic`
- **WHEN** custom-provider metadata discovery runs
- **THEN** that model's metadata SHALL be identical to its value before this change

#### Scenario: Built-in still wins over a same-named custom entry

- **GIVEN** a custom provider discovered through `providers.json` advertising a model id that collides with a built-in `provider/id`
- **WHEN** the catalogue is built
- **THEN** the built-in pi-ai model SHALL retain precedence

#### Scenario: The provider's own models.json entry replaces the built-in

- **GIVEN** `models.json` holds `providers.anthropic.models = [{ id: "claude-opus-4-8", maxTokens: 16000 }]`
- **WHEN** the catalogue is built
- **THEN** `anthropic/claude-opus-4-8` SHALL be that entry with `maxTokens` 16000

#### Scenario: No credential leaks through preserved metadata

- **GIVEN** a provider whose response is preserved with full metadata
- **WHEN** `GET /api/models` is served and discovery logs are written
- **THEN** neither SHALL contain the provider's resolved api key
- **AND** the response SHALL NOT contain the raw `compat` object

#### Scenario: Discovery never writes models.json

- **WHEN** discovery runs for any custom provider
- **THEN** `models.json` SHALL NOT be created or modified

#### Scenario: Discovery skips copies

- **GIVEN** `providers.json#providers` holds `google-vertex-global` with `copyOf: "google-vertex"`
- **WHEN** metadata discovery runs
- **THEN** no discovery request SHALL be made for `google-vertex-global`
