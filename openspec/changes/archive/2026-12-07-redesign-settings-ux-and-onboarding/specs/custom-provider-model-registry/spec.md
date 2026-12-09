## MODIFIED Requirements

### Requirement: GET /api/models SHALL project native capability metadata without credentials or compat

`GET /api/models` SHALL include the raw `thinkingLevelMap` for custom models that carry
it, alongside the existing `reasoning`, `input`, `contextWindow`, `maxTokens`, and `cost`
fields. Each row SHALL also carry the model's display `name` when the registry model has
one: `RegistryModel` (server) and `CatalogueModelRow` (shared) SHALL gain an optional
`name`, so model pickers can show names before any pi session has started. The server
SHALL NOT derive a `supportedThinkingLevels` list (agent consumers interpret the raw map;
the sole `supportedThinkingLevels` derivation lives in the bridge extension). The response
and any logs SHALL NOT include `apiKey` or other credential material, and SHALL NOT include
the raw `compat` object (carried on the registry model for proxy request formatting only).

The response SHALL carry `metadataSource` for custom models, whose value domain is
`"catalog" | "endpoint" | "fallback"`.

#### Scenario: thinkingLevelMap reaches the introspection response

- **GIVEN** a custom model carrying a native `thinkingLevelMap`
- **WHEN** `GET /api/models` is served
- **THEN** the response entry SHALL include the raw `thinkingLevelMap`
- **AND** SHALL NOT include a server-derived `supportedThinkingLevels`

#### Scenario: compat is carried for routing but never serialized to /api/models

- **GIVEN** a custom model carrying a `compat` object used for proxy request formatting
- **WHEN** `GET /api/models` is served
- **THEN** the response entry SHALL NOT contain `compat`
- **AND** the registry model SHALL still carry it for routing

#### Scenario: metadataSource reports endpoint provenance

- **GIVEN** a custom model whose capability fields came from the provider's advertised metadata
- **WHEN** `GET /api/models` is served
- **THEN** its `metadataSource` SHALL be `"endpoint"`

#### Scenario: Rows carry the model name

- **GIVEN** the built-in registry model `anthropic/claude-sonnet-5-5` has name "Claude Sonnet 5.5" and no pi session has ever started
- **WHEN** `GET /api/models` is served
- **THEN** that row SHALL carry `name: "Claude Sonnet 5.5"`
- **AND** a row whose registry model has no name SHALL omit `name`

#### Scenario: Custom model name is carried

- **GIVEN** a custom provider model whose `models.json` entry sets `name: "Local Llama"`
- **WHEN** `GET /api/models` is served
- **THEN** that row SHALL carry `name: "Local Llama"`
