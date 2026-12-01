## MODIFIED Requirements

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

## ADDED Requirements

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
