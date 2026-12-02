## MODIFIED Requirements

### Requirement: Credentials updated triggers per-session model refresh
When the server persists a credential change (`PUT /api/provider-auth/api-key`, `DELETE /api/provider-auth/:provider`, OAuth callback success, device-code completion, `PUT /api/providers`, `PATCH /api/providers/:name`, `DELETE /api/providers/:name`, `PUT /api/provider-overrides/:provider`), it SHALL broadcast `credentials_updated` to every connected bridge so they reload `auth.json` + `~/.pi/agent/providers.json` and refresh their `ModelRegistry` (which reloads `models.json`). A `PUT /api/provider-overrides/:provider` write SHALL broadcast `credentials_updated` without `refreshProviders`, after refreshing the server model registry. Each bridge SHALL then push a fresh per-session `models_list` (and `providers_list`) which the server forwards to browsers via the existing per-session broadcast.

The server SHALL NOT broadcast `models_refreshed` from any path. The previous design used a global broadcast that wiped every browser's `modelsMap` and re-requested only for the currently-selected session, which left previously-visited sessions in `subscribedRef` with empty dropdowns. The per-session `models_list` channel is self-healing without a wipe (see capability `model-refresh`).

The catalogue cache is a read consumer for `GET /api/provider-auth/status`. Its update on a non-empty `providers_list` arrival is idempotent and unobserved by browsers. An arrival carrying an empty provider list is ignored (see "API key provider registry") and logged once per session at debug level, so a bridge stuck pushing `[]` is diagnosable — the Settings UI re-fetches after each credential write and during sign-in polling. Its invalidation on last-bridge disconnect is reported through the catalogue-availability signal, not through a browser broadcast.

#### Scenario: Refresh after API-key write
- **WHEN** a client writes a new API key via `PUT /api/provider-auth/api-key`
- **THEN** the server SHALL persist the credential, broadcast `credentials_updated` to bridges, and return `{ ok: true }`
- **AND** each bridge SHALL push a fresh `models_list` for its own `sessionId` covering the new credential
- **AND** the server SHALL NOT broadcast `models_refreshed` to browsers

#### Scenario: Refresh after custom provider added
- **WHEN** a client writes a new custom provider via `PUT /api/providers` or a single-provider `PATCH /api/providers/:name`
- **THEN** the server SHALL persist the entry to `~/.pi/agent/providers.json`, broadcast `credentials_updated` to bridges, and return a success body
- **AND** each bridge SHALL run `reloadProviders(pi)` (registering the new provider via `pi.registerProvider(...)` after async `discoverModels`)
- **AND** each bridge SHALL push fresh per-session `models_list` (and `providers_list`) reflecting the new provider's models
- **AND** the server SHALL NOT broadcast `models_refreshed` to browsers

#### Scenario: Refresh after custom provider deleted
- **WHEN** a client removes a custom provider via `DELETE /api/providers/:name`
- **THEN** the server SHALL broadcast `credentials_updated` to bridges
- **AND** each bridge SHALL push fresh per-session `models_list` without the removed provider's models

#### Scenario: providers_list arrival does NOT broadcast
- **WHEN** the bridge for any session sends a `providers_list` (initial connect, fork, resume, reconnect, content change, or response to `request_providers`)
- **THEN** the server SHALL overwrite the cached catalogue snapshot via `setCatalogueForSession` when the pushed provider list is non-empty, and SHALL keep the previous snapshot when it is empty
- **AND** the server SHALL NOT broadcast `models_refreshed` to browsers regardless of whether contents changed

#### Scenario: New session spawn does NOT wipe other sessions' models
- **WHEN** a new pi process spawns and its bridge sends its first `providers_list` and `models_list`
- **THEN** the server SHALL forward `models_list` per-session via `broadcastToAll`
- **AND** the server SHALL update the catalogue cache silently
- **AND** previously-visited sessions in browsers' `subscribedRef` SHALL retain their `modelsMap` entries unchanged

#### Scenario: Stale browser query before refresh completes
- **WHEN** a client polls `GET /api/provider-auth/status` immediately after a write, before the bridge round-trip completes
- **THEN** the response SHALL reflect the previous catalogue (or the runtime fallback when no bridge catalogue is held) plus the just-written `auth.json` change (the server-side `auth.json` masked-key extraction is local and immediate; only the env/ambient fields lag the bridge round-trip)

#### Scenario: Refresh after a provider-override write
- **WHEN** a client saves a block via `PUT /api/provider-overrides/google-vertex`
- **THEN** the server SHALL refresh its model registry and broadcast `credentials_updated` with no `refreshProviders`
- **AND** each bridge SHALL run `ModelRegistry.refresh()`, re-reading `models.json`, and push a fresh per-session `models_list`

### Requirement: Vertex key check after a save
When `PUT /api/provider-auth/api-key` stores a key for `google-vertex`, the server SHALL answer without waiting, then check the key with one token-count request for the model the catalogue names for the check, with the key, without following redirects and with a 10-second timeout. The check SHALL run only when the effective `google-vertex` `baseUrl` is empty or of Vertex form (`aiplatform.googleapis.com` or `<region>-aiplatform.googleapis.com`); it SHALL post under that `baseUrl`, or under `https://aiplatform.googleapis.com` when empty. For any other host the server SHALL send nothing (the key is never sent to a custom host) and the state SHALL be `not_checked`. The status row SHALL carry `keyCheck: { state: "pending" | "ok" | "failed" | "not_checked", status?, message? }`. A 401, 403 or 404 answer, a timeout or a network error SHALL count as failed (a 404 means the model or region is not available, reported with Google's message verbatim); any other answer SHALL count as ok. The write SHALL NOT be undone when the check fails. The result SHALL be kept in memory only (lost on restart), SHALL be dropped when the key changes or the credential is removed, and a result from an older save SHALL NOT overwrite a newer one. The key SHALL NOT appear in logs or in the result.

#### Scenario: Unbound key
- **WHEN** a client stores a Vertex key and Google answers 401 "API keys are not supported by this API"
- **THEN** the save response SHALL return without waiting and the key SHALL stay stored
- **AND** the status row SHALL then carry `keyCheck: { state: "failed", status: 401, message: <Google's message> }`

#### Scenario: Bound key
- **WHEN** a client stores a Vertex key bound to a service account with access to Vertex AI
- **THEN** the status row SHALL then carry `keyCheck: { state: "ok" }`

#### Scenario: Google unreachable
- **WHEN** the check request times out
- **THEN** the row SHALL carry a failed `keyCheck` with a timeout message and the key SHALL stay stored

#### Scenario: Model the project cannot use still accepts the key
- **WHEN** the check's token-count request answers 404 because the project or region cannot use that model
- **THEN** the key SHALL stay stored
- **AND** the row SHALL carry `keyCheck: { state: "failed", status: 404, message: <Google's message> }`

#### Scenario: Regional endpoint is checked
- **WHEN** the `google-vertex` `baseUrl` is `https://europe-west4-aiplatform.googleapis.com/v1/projects/p/locations/europe-west4`
- **THEN** the check request SHALL be posted under that `baseUrl`

#### Scenario: Custom host is not contacted
- **WHEN** the `google-vertex` `baseUrl` is `https://llm-proxy.example/vertex/v1`
- **THEN** no check request SHALL be sent and the row SHALL carry `keyCheck: { state: "not_checked" }`
