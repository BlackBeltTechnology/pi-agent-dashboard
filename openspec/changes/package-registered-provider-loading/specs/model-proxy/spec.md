# Spec Delta

## MODIFIED Requirements

### Requirement: Model availability mirrors dashboard's effective catalog

`GET /v1/models` SHALL return exactly the models that `ModelRegistry.getAvailable()` exposes — i.e., models with configured authentication after composing built-in providers, `~/.pi/agent/providers.json` custom providers, `~/.pi/agent/models.json` custom models, providers registered by the global package load (see `package-provider-loading`), and OAuth state from `~/.pi/agent/auth.json`.

#### Scenario: New OAuth login appears within one request

- **GIVEN** the proxy is running and the user has not logged into Anthropic
- **AND** `GET /v1/models` does not list any `anthropic/*` model
- **WHEN** the user completes the Anthropic OAuth flow via the dashboard's `/api/provider-auth/...` endpoint
- **THEN** the next `GET /v1/models` request lists at least one `anthropic/*` model
- **AND** no server restart is required

#### Scenario: Custom provider edit reflects immediately

- **GIVEN** the proxy is running
- **WHEN** the user `PUT`s a new custom provider via `/api/providers`
- **AND** the write succeeds
- **THEN** the next `GET /v1/models` request lists the new provider's models

#### Scenario: Models without credentials hidden

- **GIVEN** `~/.pi/agent/models.json` contains a model entry whose provider has no auth configured
- **WHEN** `GET /v1/models` is called
- **THEN** that model is NOT in the response
- **AND** `getAvailable()` semantics are preserved end-to-end

#### Scenario: Manual refresh endpoint

- **WHEN** the user POSTs `/api/model-proxy/refresh` with a valid JWT
- **THEN** the registry is force-refreshed
- **AND** the next `/v1/models` request reflects any on-disk changes the eager-trigger machinery missed

#### Scenario: Package provider appears after the global load
- **GIVEN** a global package registers `acme-llm` with a key that resolves in the server's environment
- **WHEN** the global package load finishes
- **THEN** the next `GET /v1/models` SHALL list the `acme-llm/*` models without a server restart
