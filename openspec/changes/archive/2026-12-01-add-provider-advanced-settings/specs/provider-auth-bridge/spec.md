## MODIFIED Requirements

### Requirement: Bridge hot-reloads providers.json on credentials_updated
When the bridge extension receives a `credentials_updated` message, it SHALL re-read `~/.pi/agent/providers.json`, diff it against the last-registered provider snapshot, and call `pi.registerProvider(...)` for new or changed entries and `pi.unregisterProvider(...)` for removed entries — BEFORE invoking `modelRegistry.refresh()`. This ensures the model registry's subsequent refresh observes the newly-registered providers.

The snapshot (`lastRegistered`, compared by `entriesEqual`) SHALL hold, per entry, `baseUrl`, `apiKey`, `api`, a hash of `block`, `copyOf`, and for a copy a fingerprint of its base (resolved key hash, base `models.json` block hash, base model ids). A change in any of them SHALL make the entry changed and re-registered. Every copy SHALL also be re-registered on each `credentials_updated` and `ModelRegistry.refresh()`, so base key and base model changes reach it without a write. A copy SHALL skip `/v1/models` discovery and SHALL be registered from its base as `provider-copies` specifies; an entry without `copyOf` SHALL be registered with its `block` applied (`headers`/`authHeader` into `registerProvider`, `compat`/`modelOverrides` merged into each discovered model, `models[]` entries added or replacing by id).

#### Scenario: New provider added to providers.json
- **WHEN** a new `{ name, baseUrl, apiKey, api }` entry is added to `~/.pi/agent/providers.json`
- **AND** the server broadcasts `{ type: "credentials_updated" }`
- **THEN** the bridge SHALL call `pi.registerProvider(name, ...)` with models discovered from the provider's `/v1/models` endpoint (or an empty models list if discovery fails)
- **AND** the subsequent `modelRegistry.refresh()` SHALL include the new provider's models in `getAvailable()`

#### Scenario: Existing provider removed from providers.json
- **WHEN** an existing entry is removed from `~/.pi/agent/providers.json`
- **AND** the server broadcasts `{ type: "credentials_updated" }`
- **THEN** the bridge SHALL call `pi.unregisterProvider(name)` for the removed entry
- **AND** that provider's models SHALL NOT appear in `modelRegistry.getAvailable()` after refresh

#### Scenario: Existing provider edited in providers.json
- **WHEN** an existing entry's `baseUrl`, `apiKey`, `api`, `block` or `copyOf` field changes in `<agentDir>/providers.json`
- **AND** the server broadcasts `{ type: "credentials_updated" }`
- **THEN** the bridge SHALL call `pi.unregisterProvider(name)` then `pi.registerProvider(name, ...)` with the new configuration
- **AND** async model discovery SHALL use the new `baseUrl` / `apiKey`

#### Scenario: Async model discovery completes after registration
- **WHEN** `pi.registerProvider(...)` is called during hot-reload
- **AND** the provider's async `/v1/models` discovery completes
- **THEN** the existing `onProviderChanged` callback SHALL fire
- **AND** the bridge SHALL send an updated `models_list` message for the current session so the dashboard browser client refreshes its model selector

#### Scenario: providers.json unchanged between credentials_updated events
- **WHEN** `credentials_updated` is received
- **AND** `~/.pi/agent/providers.json` has not changed since the last hot-reload
- **THEN** the bridge SHALL NOT call `pi.registerProvider` or `pi.unregisterProvider` for any entry without `copyOf`
- **AND** copies SHALL be re-registered from their base without discovery
- **AND** `modelRegistry.refresh()` SHALL still be invoked to handle non-provider credential changes (e.g. OAuth)

#### Scenario: providers.json read fails
- **WHEN** `~/.pi/agent/providers.json` exists but reading or parsing it throws (parse error, IO error)
- **THEN** the bridge SHALL log the error via `console.error` with a `[dashboard]` prefix
- **AND** SHALL keep every currently registered custom provider (no `pi.unregisterProvider` / `pi.registerProvider` call) and report an empty diff
- **AND** SHALL still invoke `modelRegistry.refresh()` so other credential updates are not blocked

#### Scenario: providers.json parses but has no usable providers object
- **WHEN** `~/.pi/agent/providers.json` parses as JSON but its `providers` key is absent, `null`, or not a plain object
- **THEN** the bridge SHALL treat it like a read failure: log, keep every registered custom provider, report an empty diff

#### Scenario: A single malformed provider entry makes the whole file unreadable
- **WHEN** `~/.pi/agent/providers.json` parses but any entry under `providers` is not a plain object (e.g. `{"providers":{"a":null}}`)
- **THEN** the bridge SHALL treat the whole file as unreadable: log, keep every registered custom provider, report an empty diff

#### Scenario: Explicitly empty providers object removes custom providers
- **WHEN** `~/.pi/agent/providers.json` parses and contains `"providers": {}`
- **THEN** the bridge SHALL unregister every previously registered custom provider

#### Scenario: Missing providers.json removes custom providers
- **WHEN** `~/.pi/agent/providers.json` does not exist
- **THEN** the bridge SHALL unregister every previously registered custom provider

#### Scenario: Recovered providers.json applies normally
- **GIVEN** a previous re-sync saw an unreadable file and kept custom provider `keep`
- **WHEN** `~/.pi/agent/providers.json` is now valid and omits `keep`, and a re-sync runs
- **THEN** the bridge SHALL unregister `keep`

#### Scenario: Block edit re-registers the entry
- **WHEN** only `proxy.block.headers` changes in `<agentDir>/providers.json`
- **AND** the server broadcasts `{ type: "credentials_updated" }`
- **THEN** the bridge SHALL re-register `proxy` with the new headers

#### Scenario: Base key rotation re-registers a copy
- **WHEN** the user replaces Google Vertex AI's key and the server broadcasts `credentials_updated`
- **THEN** the bridge SHALL re-register the shared-key copy `google-vertex-global` with the new key
- **AND** SHALL NOT request `/v1/models` for it

#### Scenario: Base models.json block change re-registers a copy
- **WHEN** `models.json` `providers.google-vertex.headers` changes and the server broadcasts `credentials_updated`
- **THEN** the base fingerprint SHALL change and the bridge SHALL re-register `google-vertex-global` with the new base headers

### Requirement: Provider catalogue payload shape
Each entry in the `providers` array of `providers_list` SHALL be an object with the following fields, derived from pi's live `ModelRegistry` and the bridge's own custom-provider tracking:

- `id` (string, required): pi-ai provider id (e.g. `"anthropic"`, `"deepseek"`, `"google-vertex"`).
- `displayName` (string, required): from `modelRegistry.getProviderDisplayName(id)`. For a copy the bridge SHALL set `name` at registration to `<base display name> · <copy name>`, so the display name is that row name.
- `hasOAuth` (boolean, required): `true` iff `authStorage.getOAuthProviders().some(p => p.id === id)`.
- `configured` (boolean, required): derived from the **registry-level** `modelRegistry.getProviderAuthStatus(id).configured`. It is `true` for an environment-supplied key, matching pi's registry status; it is NOT restricted to stored credentials. This SHALL account for keys supplied via `pi.registerProvider(...)` (stored in pi's `providerRequestConfigs`), not only `auth.json` credentials. When `getProviderAuthStatus` is unavailable on the registry, the bridge MAY fall back to `authStorage.has(id)`.
- `source` (`"stored" | "environment" | "fallback" | "runtime" | "models_json_key" | "models_json_command" | undefined`, optional): from `modelRegistry.getProviderAuthStatus(id).source`, falling back to `authStorage.getAuthStatus(id).source` when the registry-level status is unavailable.
- `envVar` (string, optional): the first env var name returned by pi-ai's `findEnvKeys(id)`.
- `ambient` (boolean, optional): `true` when `pi-ai.getEnvApiKey(id) === "<authenticated>"` (Vertex ADC / Bedrock IAM).
- `expires` (number, optional): for OAuth credentials, the `expires` timestamp from `auth.json`.
- `custom` (boolean, optional): `true` iff the bridge itself registered this provider via `pi.registerProvider(...)` from `<agentDir>/providers.json` (`agentDir` honours `PI_CODING_AGENT_DIR`). This includes copies (entries with `copyOf`). Consumers (notably `provider-auth-storage.ts::_buildAuthStatus`) SHALL use this flag to suppress API-key auth rows for custom providers, whose rows are contributed by the custom-endpoint source instead.
- `modelsSetByExtension` (boolean, optional): `true` iff a pi extension other than the bridge registered this provider with `models` or `modifyModels` (e.g. Google OAuth), so its model list comes from that extension. The server SHALL use this flag, and nothing else, to mark the provider's `models.json` block read-only (`provider_overrides.set_by_extension`). Absent means `false`.

The catalogue SHALL be the union of `authStorage.getOAuthProviders().map(p => p.id)` AND every distinct `provider` value from `modelRegistry.getAll()`. Duplicates are deduplicated by `id`.

The `custom` flag SHALL be set synchronously when the bridge attempts to register a provider from `providers.json`, **independently** of asynchronous model-discovery completion. Specifically, the bridge SHALL track custom-provider ids the moment `registerEntry` is invoked — before any `await` — so that the very first `providers_list` push (typically fired from `session_start` shortly after `activate()` kicked off async `registerEntry` calls) carries the correct flags. This rules out a race where the first push leaks custom providers into the credential-status api-key rows until the async discovery probe resolves.

#### Scenario: Built-in API-key provider
- **WHEN** pi-ai's `MODELS` table contains a model with `provider: "deepseek"` and the user has not configured any auth
- **THEN** the catalogue SHALL contain `{id: "deepseek", displayName: "DeepSeek", hasOAuth: false, configured: false, envVar: undefined, ambient: undefined}` with no `custom` field

#### Scenario: Provider with env var set but no auth.json entry
- **WHEN** `OPENAI_API_KEY` is exported to the bridge process
- **THEN** the `openai` catalogue entry SHALL have `configured: true`, `source: "environment"`, `envVar: "OPENAI_API_KEY"`
- **NOTE** `configured` reflects pi's registry-level status, which counts an environment key as a usable credential; the previously specified `configured: false` contradicted that source and is corrected here

#### Scenario: OAuth provider with stored credentials
- **WHEN** `auth.json` contains `{ "anthropic": { type: "oauth", access, refresh, expires } }`
- **THEN** the `anthropic` catalogue entry SHALL have `hasOAuth: true`, `configured: true`, `source: "stored"`, `expires: <timestamp>`

#### Scenario: Ambient credential (Vertex ADC)
- **WHEN** `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` are all set
- **THEN** the `google-vertex` catalogue entry SHALL have `ambient: true` and `source: "environment"`

#### Scenario: Extension-registered provider visible
- **WHEN** another pi extension calls `pi.registerProvider("custom-llm", { models: [...], oauth: {...} })`
- **THEN** the next `providers_list` push SHALL contain a `custom-llm` entry with `hasOAuth: true`

#### Scenario: Saved custom provider reports configured (regression)
- **WHEN** `~/.pi/agent/providers.json` contains a `proxy` entry with a valid `apiKey` and the bridge has registered it via `registerEntry`
- **AND** `auth.json` has NO `proxy` entry (the key lives only in pi's `providerRequestConfigs`)
- **THEN** `modelRegistry.getProviderAuthStatus("proxy").configured` SHALL be `true`
- **AND** the `proxy` catalogue entry SHALL have `configured: true`
- **AND** the dashboard SHALL NOT report `proxy` as lacking a key

#### Scenario: Custom provider from providers.json carries custom:true on first push (regression)
- **WHEN** `~/.pi/agent/providers.json` contains a `proxy` entry with `baseUrl` pointing to an OpenAI-compatible endpoint
- **AND** the bridge's `activate()` has begun async `registerEntry("proxy", ...)` but `discoverModels` for `proxy` has NOT yet resolved
- **AND** the bridge calls `buildProviderCatalogue()` to build the first `providers_list` payload
- **THEN** the catalogue SHALL include a `proxy` entry with `custom: true`
- **AND** the server-side consumer `_buildAuthStatus` SHALL skip emitting an API-key row for `proxy`
- **AND** the credential-status api-key rows SHALL NOT include `proxy`

#### Scenario: discoverModels failure for a custom provider
- **WHEN** the bridge's `discoverModels` for `proxy` resolves with HTTP failure or network timeout
- **THEN** `proxy` SHALL still be present in `lastRegistered`
- **AND** the next `providers_list` push SHALL still carry `custom: true` for `proxy`
- **AND** `proxy` SHALL still be filtered out of the credential-status api-key rows

#### Scenario: Registry reports a stored OAuth credential as configured
- **WHEN** `auth.json` holds an OAuth credential for `anthropic`
- **THEN** the `anthropic` catalogue entry SHALL have `configured: true`, `source: "stored"`
- **AND** consumers SHALL NOT read that entry as evidence that an API key exists for the provider

#### Scenario: Copy row in the catalogue
- **WHEN** `<agentDir>/providers.json` holds `google-vertex-global` with `copyOf: "google-vertex"` and the bridge registered it
- **THEN** the catalogue SHALL contain `{ id: "google-vertex-global", displayName: "Google Vertex AI · global", custom: true }`

#### Scenario: Extension-set models are flagged
- **WHEN** another pi extension calls `pi.registerProvider("google", { modifyModels })`
- **THEN** the `google` catalogue entry SHALL carry `modelsSetByExtension: true`
- **AND** a built-in provider no extension registered SHALL carry no `modelsSetByExtension` field

#### Scenario: Bridge-registered providers are not flagged
- **WHEN** the bridge registers the custom endpoint `proxy` from `providers.json` with discovered `models`
- **THEN** the `proxy` catalogue entry SHALL NOT carry `modelsSetByExtension: true`
