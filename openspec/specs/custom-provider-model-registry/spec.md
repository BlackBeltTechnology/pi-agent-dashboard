# custom-provider-model-registry Specification

## Purpose
TBD - created by archiving change add-agent-role-model-tools. Update Purpose after archive.

## Requirements

### Requirement: The dashboard server SHALL register custom providers into its own registry

Custom providers live in `~/.pi/agent/providers.json#providers` (the dashboard's store; pi core never reads it). Every pi session gets them via the globally-registered bridge extension's `pi.registerProvider()`. The dashboard SERVER process is NOT a pi session and does not run that extension, so its `InternalRegistry` custom-provider loop SHALL be filled: for each `providers.json#providers` entry without `copyOf` the server SHALL discover the provider's models (live `/v1/models` fetch), enrich metadata, and register them into `InternalRegistry` with the provider's `baseUrl`/`api` and the entry's `block` applied (`headers`/`authHeader` through `runtime.registerProvider`; `compat`/`modelOverrides` merged into each model; `models[]` entries added or replacing by id). An entry with `copyOf` SHALL be registered as a non-built-in projection from its base as `provider-copies` specifies, without discovery. Result: the server's catalogue matches what pi sessions see.

`providers.json` remains the sole dashboard store for custom providers and copies. The dashboard SHALL write `<agentDir>/models.json` only through the explicit provider-override save (`PUT /api/provider-overrides/:provider`, see `provider-overrides`) for a built-in provider or a provider defined only in `models.json`, never while registering, discovering or updating a custom provider or copy. No migration of existing config occurs.

#### Scenario: Server registers a custom provider's models

- **GIVEN** `providers.json#providers` contains `bence-proxy` with a reachable `baseUrl`
- **WHEN** the server builds its `InternalRegistry` catalogue
- **THEN** `bence-proxy` models SHALL be present
- **AND** each SHALL carry the provider's `baseUrl` (NOT an empty string) so the model-proxy can route it

#### Scenario: GET /api/models returns custom-provider models

- **GIVEN** custom provider `bence-proxy` in `providers.json`
- **WHEN** a client calls `GET /api/models`
- **THEN** the response SHALL include `bence-proxy` models (previously zero — the server's custom loop was a no-op)

#### Scenario: models.json is never written by the dashboard

- **WHEN** the dashboard registers, discovers, or updates any custom provider or copy
- **THEN** `<agentDir>/models.json` SHALL NOT be created or modified
- **AND** only an explicit provider-override save SHALL modify it

#### Scenario: Copy is not discovered

- **GIVEN** `providers.json#providers` contains `google-vertex-global` with `copyOf: "google-vertex"`
- **WHEN** the server builds its catalogue
- **THEN** no `/v1/models` request SHALL be made for it and its models SHALL be the base's effective models

#### Scenario: Custom endpoint block headers reach server calls

- **GIVEN** `bence-proxy` holds `block: { headers: { "X-Team": "t" }, authHeader: true }`
- **WHEN** the server proxies a `bence-proxy` model call or a plugin calls it
- **THEN** the request SHALL carry `X-Team: t` and the key as `Authorization: Bearer`

### Requirement: Server custom-provider discovery SHALL be triggered on provider changes and be atomic

Server-side discovery SHALL run when a provider is added/edited/removed (the server already owns that CRUD via `provider-routes.ts`) and MAY be cached between changes. The server's write of `providers.json#providers` SHALL be atomic (tmp+rename) so concurrent readers never observe a partial file.

#### Scenario: Adding a provider refreshes the server catalogue

- **GIVEN** the server is running
- **WHEN** a user adds a custom provider via the dashboard
- **THEN** the server SHALL discover its models and include them in `GET /api/models` without a restart

#### Scenario: Server provider write is atomic

- **WHEN** the server persists a `providers.json#providers` change
- **THEN** it SHALL write to a temp sibling then rename
- **AND** the file MUST NEVER be observed partially written

### Requirement: pi sessions SHALL continue to receive custom providers via the bridge extension

The extension's per-session `registerProvider()` path (globally registered bridge) remains the route, extended only as the last paragraph of this requirement states: interactive sessions, flows, subagents, and standalone `pi` runs continue to get custom providers that way. `preRegisterProviderAuth` SHALL be retained to close the newly-added-provider spawn window (auth available before the ~10s `/v1/models` discovery resolves). The extension SHALL NOT write `models.json`.

Before the bridge's activation completes, every custom provider in `providers.json` (other than a `copyOf` entry) that has a usable entry in a bridge-owned discovery cache SHALL be registered with that cached model list, without network access. An entry is usable when it is non-empty and was recorded for the provider's current `baseUrl` and current API key. When pi was started naming a custom provider `<p>` without a usable cache entry — via `--provider <p>`, or via `--model <p>/<id>` where `<p>` is the text before the first `/` — compared case-insensitively, activation SHALL additionally run a live `/v1/models` discovery for `<p>` alone, bounded by 5 seconds, and register its models before completing. No other provider's discovery SHALL delay activation. As a result a pi process started with `--model <custom-provider>/<id>` resolves that model at startup whenever the provider is cached or answers within the bound.

Every successful, non-empty live discovery (startup, background, re-sync or explicit refresh) SHALL record that provider's model ids and advertised metadata in the cache; a failed or empty discovery SHALL NOT change the cache. The cache SHALL NOT contain API keys, tokens or header values; it MAY contain a one-way fingerprint of the key. Concurrent pi processes writing the cache SHALL NOT remove each other's provider entries. A startup discovery that fails or times out SHALL be logged with the provider name, SHALL NOT fail activation, and the provider SHALL fall back to the existing background discovery. Background discovery SHALL keep running for every provider as before, including providers registered from the cache, and re-sync and explicit refresh SHALL keep working as before, replacing any startup list with the freshly discovered one.

Each registered `providers.json` entry SHALL carry its `block`: `headers` and `authHeader` go into `registerProvider`; `compat` and `modelOverrides` are merged into each discovered model definition; `models[]` entries are added or replace by id. An entry with `copyOf` SHALL skip discovery and SHALL be registered from its base as `provider-copies` specifies: the base's effective models from the session `ModelRegistry` with `baseUrl` and `headers` stripped, the base's `models.json` block auth fields overlaid by the copy's `block`, the key from the copy's `apiKey` or else `ModelRegistry.getApiKeyForProvider(<base>)`, and `name` set at registration. Built-in providers' `models.json` blocks reach sessions through pi itself (`ModelRegistry.refresh()` reloads `models.json`).

#### Scenario: Spawned session resolves a custom-provider model

- **GIVEN** a custom provider in `providers.json` and a role/ref pointing at one of its models
- **WHEN** a flow or subagent session is spawned and resolves that ref
- **THEN** resolution SHALL succeed via the inherited/registered session registry
- **AND** SHALL NOT require the dashboard server to be running

#### Scenario: Startup --model naming a cached custom-provider model

- **GIVEN** provider `proxy` in `providers.json` and a cache entry for `proxy` listing `cc/claude-sonnet-5-5`
- **WHEN** pi is started with `--model proxy/cc/claude-sonnet-5-5`
- **THEN** pi SHALL start on that model and the bridge SHALL register with the dashboard
- **AND** activation SHALL NOT wait on a network request to `proxy`

#### Scenario: Startup --model with a cold cache

- **GIVEN** provider `proxy` in `providers.json`, no cache entry, and `/v1/models` answering within the timeout with `cc/claude-sonnet-5-5`
- **WHEN** pi is started with `--model proxy/cc/claude-sonnet-5-5`
- **THEN** pi SHALL start on that model
- **AND** the cache SHALL afterwards hold `proxy`'s discovered model ids

#### Scenario: Unreachable provider not named by --model adds no startup delay

- **GIVEN** provider `down` whose `/v1/models` never answers and has no cache entry
- **WHEN** pi starts without a `--model` naming `down`
- **THEN** activation SHALL NOT wait on `down`
- **AND** `down`'s auth SHALL be registered and its background discovery SHALL still run

#### Scenario: Unreachable provider named by --model is bounded

- **GIVEN** provider `down` whose `/v1/models` never answers and has no cache entry
- **WHEN** pi starts with `--model down/x`
- **THEN** activation SHALL complete within 5 seconds of starting that discovery
- **AND** a log line SHALL name `down` and the failure

#### Scenario: Cache entry for a changed baseUrl or key is ignored

- **GIVEN** a cache entry for `proxy` recorded under a different `baseUrl` or a different API key than the current `providers.json` entry
- **WHEN** the bridge activates
- **THEN** the entry SHALL NOT be used and `proxy` SHALL be discovered live

#### Scenario: Failed discovery does not poison the cache

- **GIVEN** a cache entry for `proxy` listing models A and B
- **WHEN** a later discovery for `proxy` fails or returns an empty list
- **THEN** the cache entry SHALL still list A and B

#### Scenario: Concurrent writers keep each other's entries

- **GIVEN** two pi processes that each successfully discover a different provider
- **WHEN** both write the cache
- **THEN** the cache SHALL afterwards hold an entry for each provider

#### Scenario: --provider form with a cold cache

- **GIVEN** provider `proxy` with no cache entry, answering within the bound
- **WHEN** pi is started with `--provider proxy --model cc/claude-sonnet-5-5`
- **THEN** pi SHALL start on `proxy/cc/claude-sonnet-5-5`

#### Scenario: Explicit refresh updates the cache

- **GIVEN** a cache entry for `proxy` listing model A
- **WHEN** the user forces a refresh of `proxy` and discovery returns A and B
- **THEN** the cache entry SHALL list A and B

#### Scenario: Cache holds no credentials

- **WHEN** the bridge writes the discovery cache after a successful discovery
- **THEN** the written file SHALL contain no API key, token or header value from `providers.json`

#### Scenario: Background discovery replaces the startup list

- **GIVEN** `proxy` was registered at activation from a cache listing models A and B
- **WHEN** background discovery returns A and C
- **THEN** the registered `proxy` models SHALL be A and C
- **AND** the cache entry SHALL be updated to A and C

#### Scenario: Custom endpoint block applies in sessions

- **GIVEN** `proxy` holds `block: { headers: { "X-Team": "t" }, modelOverrides: { "m1": { maxTokens: 8192 } } }`
- **WHEN** the bridge registers `proxy`
- **THEN** `registerProvider` SHALL carry `X-Team: t` and model `m1` SHALL report `maxTokens` 8192

#### Scenario: Copy registered from its base without discovery

- **GIVEN** `google-vertex-global` with `copyOf: "google-vertex"` and no `apiKey`
- **WHEN** the bridge activates
- **THEN** it SHALL register `google-vertex-global` with the base's models and key and its own `block.baseUrl`
- **AND** SHALL NOT request `/v1/models` for it

### Requirement: The server SHALL read native nested models.json metadata

The dashboard server's `models.json` reader SHALL read `<agentDir>/models.json`, where `agentDir` honours
`PI_CODING_AGENT_DIR` (default `~/.pi/agent`), and SHALL parse it as pi does: a byte-order mark, `//` comments
and trailing commas are accepted. It SHALL parse the native Pi nested format `providers.<provider>.models[]` in
addition to the existing top-level array and top-level `{ models: [] }` shapes, and SHALL return every
`providers.<provider>` block, with or without `models[]`, for the server to apply. Each nested model SHALL be
flattened into a custom-model entry stamped with its parent `provider` name and carrying `id`, `contextWindow`,
`maxTokens`, `reasoning`, `thinkingLevelMap`, and `compat` when present. The dashboard SHALL write `models.json`
only through the provider-override write (see `provider-overrides`), one provider block at a time. Parsing SHALL
be defensive: a malformed provider block SHALL yield no entries and no block for that provider and SHALL NOT
throw.

#### Scenario: Nested provider models are read

- **GIVEN** `~/.pi/agent/models.json` contains `providers.newapi.models = [{ id: "glm-5.2", contextWindow: 200000, maxTokens: 65536, reasoning: true, thinkingLevelMap: {...}, compat: {...} }]`
- **WHEN** the server builds its registry
- **THEN** a custom-model entry for `newapi/glm-5.2` SHALL be present carrying `contextWindow: 200000`, `maxTokens: 65536`, `reasoning: true`, the `thinkingLevelMap`, and the `compat` object

#### Scenario: Legacy top-level shapes still work

- **GIVEN** `models.json` is a top-level array (or `{ models: [] }`) of custom-model entries
- **WHEN** the server reads it
- **THEN** those entries SHALL be read exactly as before

#### Scenario: Malformed native block does not break the catalogue

- **GIVEN** `providers.newapi.models` is not an array (or an entry is malformed)
- **WHEN** the server reads `models.json`
- **THEN** the malformed block SHALL contribute no entries
- **AND** the server SHALL NOT throw and other providers/entries SHALL still be read

#### Scenario: Commented file is read as pi reads it

- **GIVEN** `models.json` starts with a byte-order mark and holds `// comments` and a trailing comma
- **WHEN** the server reads it
- **THEN** its providers and models SHALL be read, not dropped

#### Scenario: Endpoint-only block is returned

- **GIVEN** `providers.google-vertex = { baseUrl: "https://aiplatform.googleapis.com/v1/projects/p/locations/global" }` with no `models`
- **WHEN** the server reads `models.json`
- **THEN** the reader SHALL return that block

#### Scenario: Agent dir from the environment

- **GIVEN** `PI_CODING_AGENT_DIR` is `/srv/pi-agent`
- **WHEN** the server reads `models.json`
- **THEN** it SHALL read `/srv/pi-agent/models.json`

### Requirement: Native capability metadata SHALL win over discovery fallback

For a custom `provider/id` present in BOTH live `/v1/models` discovery and native
`models.json`, the server registry SHALL merge them at the field level: routing fields
(`baseUrl`, `api`, existence, `oauthCompatible`) SHALL come from discovery, and capability
fields (`contextWindow`, `maxTokens`, `reasoning`, `thinkingLevelMap`, `compat`, `input`,
`cost`) SHALL come from native `models.json` and SHALL override BOTH endpoint-advertised
values and the api-typed fallback floors. `oauthCompatible` SHALL NOT be overridden by
native `models.json` (the native format has no such field; it stays from
discovery/built-in `isOauthIncompatible` logic so the OAuth-incompat filter is not
bypassed). A native-only entry (no live discovery match — e.g. `/v1/models` unavailable or
IDs-only) SHALL still surface in the catalogue. Built-in pi-ai models SHALL retain
precedence over any custom `provider/id` and SHALL NOT be overridden by a custom
`models.json` entry authored under a built-in provider name.

Capability precedence for a custom `provider/id` SHALL be, per field, first hit wins:

1. native `~/.pi/agent/models.json`
2. endpoint-advertised metadata from the provider's model list
3. the name-matched catalog probe (in-session surface only)
4. api-typed fallback floors

#### Scenario: Native values override fallback floors

- **GIVEN** discovery returns `newapi/glm-5.2` with fallback ctx `128000` / maxTokens `16384` / `reasoning:false` / `input:["text"]` / zero `cost`
- **AND** native `models.json` declares `newapi/glm-5.2` with ctx `200000` / maxTokens `65536` / `reasoning:true`, a `thinkingLevelMap`, `input:["text","image"]`, and a non-zero `cost`
- **WHEN** the server builds its catalogue
- **THEN** the resulting `newapi/glm-5.2` SHALL report ctx `200000`, maxTokens `65536`, `reasoning:true`, the native `thinkingLevelMap`, the native `input`, and the native `cost`
- **AND** its `baseUrl`/`api`/`oauthCompatible` SHALL come from the discovered provider so the model-proxy can route it

#### Scenario: Native values override endpoint-advertised values

- **GIVEN** a provider advertising `newapi/glm-5.2` with ctx `200000` in its model list
- **AND** native `models.json` declares `newapi/glm-5.2` with ctx `1000000`
- **WHEN** the server builds its catalogue
- **THEN** `newapi/glm-5.2` SHALL report ctx `1000000`

#### Scenario: Native-only entry survives a discovery outage

- **GIVEN** `/v1/models` is unavailable (discovery returns no models for `newapi`)
- **AND** native `models.json` declares `newapi/glm-5.2`
- **WHEN** the server builds its catalogue
- **THEN** `newapi/glm-5.2` SHALL still be present with its native capability metadata
- **AND** its `baseUrl`/`api` SHALL be resolved from `providers.json#providers.newapi`

#### Scenario: Discovered model keeps fallback floors only where the endpoint was silent

- **GIVEN** discovery returns `newapi/other-model` and native `models.json` has no matching entry
- **AND** the provider advertised no capability fields for `newapi/other-model`
- **WHEN** the server builds its catalogue
- **THEN** `newapi/other-model` SHALL retain its api-typed fallback capability floors

#### Scenario: Discovered model prefers advertised values over floors

- **GIVEN** discovery returns `newapi/other-model` and native `models.json` has no matching entry
- **AND** the provider advertised ctx `1000000` and `reasoning: true` for it
- **WHEN** the server builds its catalogue
- **THEN** `newapi/other-model` SHALL report ctx `1000000` and `reasoning: true`
- **AND** SHALL NOT report the api-typed floors for those fields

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

### Requirement: Model-registry refresh SHALL honor cancellation and surface provider errors

pi 0.84.1 changed `ModelRegistry.refresh()` to accept `ModelsRefreshOptions` and return a `ModelsRefreshResult` instead of discarding cancellation and provider errors. Every dashboard call site SHALL pass the options it needs and SHALL inspect the result rather than fire-and-forget. A refresh that fails for one provider SHALL NOT be reported as a successful refresh.

#### Scenario: Refresh result is inspected

- **WHEN** the dashboard triggers a model-registry refresh
- **THEN** it SHALL read the returned `ModelsRefreshResult`
- **AND** it SHALL NOT discard the return value

#### Scenario: Provider error is surfaced, not swallowed

- **WHEN** a refresh completes with a per-provider error in its result
- **THEN** that error SHALL be logged with the provider identity
- **AND** the refresh SHALL NOT be reported to the caller as fully successful

#### Scenario: Refresh is not wrapped in a bare catch

- **WHEN** a refresh call site is invoked
- **THEN** it SHALL NOT discard the outcome inside an empty `catch {}` block

#### Scenario: Cancellation is propagated

- **WHEN** a caller supplies an abort signal in `ModelsRefreshOptions`
- **AND** that signal aborts before the refresh completes
- **THEN** the refresh SHALL stop and the aborted outcome SHALL be distinguishable from a successful refresh

#### Scenario: Scoped provider refresh

- **WHEN** only one provider's catalog needs re-fetching
- **THEN** the call site SHALL pass that provider in `ModelsRefreshOptions` rather than refreshing every provider

### Requirement: Built-in models SHALL come from the installed pi-ai runtime

The built-in model set the server exposes SHALL be the catalogue of the pi-ai runtime actually resolved at run time, not a catalogue frozen at a minimum supported version. Registry construction SHALL succeed regardless of which supported runtime generation is resolved.

#### Scenario: Catalogue tracks the resolved runtime

- **WHEN** the resolved pi-ai runtime's built-in catalogue contains a model
- **AND** that model's provider has a usable credential
- **THEN** `GET /api/models` SHALL include that model

#### Scenario: Newer runtime is not rejected

- **WHEN** the resolved runtime exposes the factory API rather than the global-registry API
- **THEN** the server model registry SHALL still be constructible
- **AND** `GET /api/models` SHALL respond `200` rather than `503 MODEL_PROXY_RUNTIME_MISSING`

#### Scenario: Custom and native model composition is unaffected

- **WHEN** the built-in catalogue is sourced from either supported runtime generation
- **THEN** discovery-sourced custom-provider models, native `models.json` metadata precedence, credential filtering, and `provider/id` deduplication SHALL behave exactly as specified for the existing registry

### Requirement: Registry composition SHALL NOT be perturbed by how built-ins are sourced

The mechanism used to obtain built-in models from the resolved runtime SHALL NOT change which entries the registry's composition pass sees, nor which entry wins deduplication. A built-in model SHALL win deduplication over a same `provider/id` entry from a custom provider discovered through `providers.json`. A built-in provider's own `models.json` block is not such an entry: a `providers.<id>.models[]` entry with the id of a built-in model SHALL replace that model, as pi does.

#### Scenario: Custom providers do not enter the built-in pass

- **WHEN** the registry composes built-in models with custom-provider models
- **THEN** a custom provider SHALL NOT be enumerated as a built-in provider by the runtime surface
- **AND** the native `models.json` capability projection for that provider's models SHALL be the one retained

#### Scenario: Built-in still wins over a same-named custom entry

- **WHEN** a custom provider discovered through `providers.json` declares the same `provider/id` as a built-in model
- **THEN** the built-in model SHALL win deduplication exactly as specified today

#### Scenario: The provider's own models.json entry replaces the built-in

- **WHEN** `models.json` holds `providers.openai.models = [{ id: "gpt-5", contextWindow: 64000 }]` and pi ships a built-in `openai/gpt-5`
- **THEN** the registry's `openai/gpt-5` SHALL be the `models.json` entry with `contextWindow` 64000

### Requirement: Provider and credential changes SHALL reach the session model list without restart

A live session's model list SHALL reflect the current provider configuration (`providers.json`, `models.json`) and stored credentials (`auth.json`) without restarting the pi session. Opening the model selector SHALL be sufficient to resynchronize, even when the dashboard's change notification never reached the session. Opening the selector SHALL NOT make the session fetch pi's remote model catalogues; a server-side refresh of package-provider model lists per `package-provider-loading` is permitted. Discovering the model list of a custom provider is permitted only when the re-sync detects that provider as added or changed. Concurrent re-syncs SHALL NOT return a model list before an in-flight provider registration completes.

#### Scenario: Provider added while notification was missed

- **WHEN** a provider is added to `providers.json`
- **AND** the session did not receive the change notification
- **AND** the user opens the model selector for that session
- **THEN** the returned model list SHALL include the new provider's models

#### Scenario: Provider removed while notification was missed

- **WHEN** a provider is removed from `providers.json`
- **AND** the session did not receive the change notification
- **AND** the user opens the model selector
- **THEN** the returned model list SHALL NOT include that provider's models

#### Scenario: Credential-only change notified

- **WHEN** a credential is stored for a built-in provider without any `providers.json` change
- **AND** the session receives the change notification
- **THEN** the model list pushed in response SHALL include that provider's models

#### Scenario: Selector open stays local

- **WHEN** the user opens the model selector
- **THEN** the session's registry refresh SHALL NOT request pi's remote model catalogues
- **AND** when `providers.json` is unchanged, the session SHALL make no provider model-discovery request
- **AND** any model-list network request SHALL come only from the server's throttled package-provider refresh

#### Scenario: Concurrent re-syncs wait for in-flight registration

- **WHEN** a provider re-sync is registering a newly added provider
- **AND** a second re-sync starts before that registration completes
- **THEN** the second re-sync SHALL complete only after the first registration completed

### Requirement: Explicit provider refresh SHALL re-discover a provider in every live session

When a session receives `credentials_updated` naming providers in `refreshProviders`, it SHALL treat each named provider still present in `providers.json` as changed, even when its connection details are unchanged: drop its registration, re-register it (re-fetching its `/models` list and re-reading its native `models.json` entries), and push a fresh model list. Names absent from `providers.json` SHALL be ignored. Providers not named SHALL NOT be re-discovered. A `credentials_updated` without `refreshProviders` SHALL behave exactly as before. Opening the model selector SHALL remain local-only.

#### Scenario: Endpoint model list changed

- **WHEN** `proxy`'s `/models` endpoint adds model `new-model` while `providers.json` is unchanged
- **AND** the session receives `credentials_updated` with `refreshProviders: ["proxy"]`
- **THEN** the pushed model list SHALL include `proxy/new-model`

#### Scenario: Endpoint model removed

- **WHEN** `proxy`'s endpoint stops listing `old-model`
- **AND** the session receives `credentials_updated` with `refreshProviders: ["proxy"]`
- **THEN** the pushed model list SHALL NOT include `proxy/old-model`

#### Scenario: Only the named provider is re-discovered

- **WHEN** `proxy` and `vllm` are registered and the session receives `refreshProviders: ["proxy"]`
- **THEN** exactly one provider model-discovery request SHALL be made, to `proxy`

#### Scenario: Unknown name is ignored

- **WHEN** the session receives `refreshProviders: ["missing"]` and `missing` is not in `providers.json`
- **THEN** no discovery request SHALL be made and no error SHALL be raised

#### Scenario: Plain notification unchanged

- **WHEN** the session receives `credentials_updated` without `refreshProviders` and `providers.json` is unchanged
- **THEN** no provider model-discovery request SHALL be made

### Requirement: The server applies models.json blocks the hybrid way

The server's runtime SHALL stay built with `modelsPath: null`. On every registry refresh the server SHALL apply
each built-in provider's `models.json` block in two parts:
1. **Auth-side fields → pi.** `runtime.registerProvider(id, { baseUrl, headers, authHeader, apiKey })`, values
   passed as literals, `$NAME` resolved from the server's environment. pi's composer then applies them when
   resolving auth, on the model-proxy path and on the plugin path alike, with OAuth preserved and a stored
   credential still beating a configured `apiKey`. A built-in whose block was removed SHALL be unregistered back
   to the bare built-in. Built-in projections SHALL be tracked apart from custom ones.
2. **Model-side fields → dashboard.** `getAllModels()` SHALL apply the block's `baseUrl`, `compat`,
   `modelOverrides` and `models[]` to the built-in model copies in pi's order: the provider `baseUrl` replaces a
   built-in model's (except for Radius); a `models[]` entry replaces the model with the same id and its own
   `baseUrl` wins; `modelOverrides.<id>` merges last. The result feeds `GET /api/models` and the model object
   passed to `runtime.streamSimple`.

A block failing `provider-overrides`' two validation layers SHALL be skipped (the bare built-in stays) with a
registry error naming the provider, as pi does. The Radius override SHALL keep precedence over a block.
`GET /api/models` SHALL NOT project `headers` or `apiKey`. `$NAME` can resolve differently on the server and in a
session; this is not reconciled.

#### Scenario: Endpoint-only block reaches server calls

- **GIVEN** `models.json` holds `providers.google-vertex = { baseUrl: "https://aiplatform.googleapis.com/v1/projects/p/locations/global" }` and no `models`
- **WHEN** the server calls a `google-vertex` model
- **THEN** the request SHALL go to that `baseUrl`, the same endpoint a pi session uses

#### Scenario: Provider URL wins over a built-in model's

- **GIVEN** a built-in model with its own `baseUrl` and a provider block `baseUrl`
- **WHEN** the server builds the model
- **THEN** the model SHALL use the provider block's `baseUrl`

#### Scenario: Bearer header follows authHeader on both paths

- **GIVEN** `providers.openai = { baseUrl: "https://proxy.example/v1", authHeader: true }`
- **WHEN** the server calls an `openai` model through the model proxy and through a plugin
- **THEN** both requests SHALL send the key as `Authorization: Bearer`

#### Scenario: Block headers reach server calls

- **GIVEN** `providers.openai.headers = { "X-Org": "o1" }`
- **WHEN** the server calls an `openai` model
- **THEN** the request SHALL carry `X-Org: o1`

#### Scenario: Removed block restores the bare built-in

- **GIVEN** the server applied `providers.openai.baseUrl` and the block is then removed
- **WHEN** the registry refreshes
- **THEN** `openai` models SHALL use the built-in `baseUrl` and no block header

#### Scenario: Model override applies on the server

- **GIVEN** `providers.google-vertex.modelOverrides["gemini-3-flash-preview"] = { maxTokens: 32768 }`
- **WHEN** `GET /api/models` lists `google-vertex/gemini-3-flash-preview`
- **THEN** its `maxTokens` SHALL be `32768`

#### Scenario: Failing block is skipped with an error

- **GIVEN** `providers.openai = { api: "openai-completions" }` (no customising field)
- **WHEN** the registry refreshes
- **THEN** `openai` SHALL keep its bare built-in models and the registry SHALL report an error naming `openai`

#### Scenario: Radius keeps precedence

- **GIVEN** the Radius override is active for a provider that also has a `models.json` `baseUrl`
- **WHEN** the server builds that provider's models
- **THEN** the Radius values SHALL win

#### Scenario: Headers are not projected

- **GIVEN** `providers.openai.headers = { "X-Proxy-Token": "secret" }`
- **WHEN** a client reads `GET /api/models`
- **THEN** no response field SHALL contain `X-Proxy-Token` or its value

### Requirement: The server never runs a command from models.json

The server SHALL NOT execute a `!command` value from `models.json` or from a `providers.json` `block` or copy key.
A block holding one SHALL be applied without that value; the affected credential falls back to the stored one.
A model whose key or headers still need the command SHALL be excluded from server-side calls with reason
`command_value`; pi sessions run it as before.

#### Scenario: Command values stay in sessions

- **GIVEN** `providers.corp-llm.apiKey = "!op read op://ai/key"` in `models.json` and no stored key for `corp-llm`
- **WHEN** the server builds its registry
- **THEN** it SHALL NOT run the command, and `corp-llm` models SHALL be excluded from server calls with reason `command_value`

#### Scenario: Stored credential replaces a command key

- **GIVEN** `providers.openai.apiKey = "!op read op://ai/openai"` and `auth.json` holds an OpenAI key
- **WHEN** the server calls an `openai` model
- **THEN** it SHALL use the stored key and SHALL NOT run the command
