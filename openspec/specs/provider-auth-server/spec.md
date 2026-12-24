# provider-auth-server Specification

## Purpose
Server-side contract for managing pi LLM provider credentials: OAuth handler registry, `auth.json` CRUD with atomic write+lockfile, the bridge-pushed provider catalogue cache, and the `GET /api/provider-auth/status` API surface that drives the Settings → Provider Authentication UI.

## Requirements

### Requirement: OAuth provider registry

The server SHALL derive its registry of OAuth providers from the provider definitions of the pi runtime it depends on — every built-in provider that advertises an OAuth login — not from a hand-maintained set of per-provider flow implementations. Each registry entry SHALL expose the provider id, a display name taken from the provider's own OAuth login name, and a `flowType` of `auth_code` or `device_code`. `flowType` is a UI hint (which pane opens first) drawn from a small static table (`anthropic`, `openai-codex`, `openai`, `openrouter`, `radius`, `google-ai-ultra` → `auth_code`; any other id → `device_code`); it SHALL NOT gate which flows a provider may run. `GET /api/provider-auth/providers` SHALL be derived directly from this registry.

The built-in `radius` provider SHALL be included, because on pi 1.0.0 its OAuth always targets pi's default Radius gateway and needs no dashboard-managed configuration. It SHALL be excluded — from `GET /api/provider-auth/providers`, `GET /api/provider-auth/handlers` and `POST /api/provider-auth/start` — while a **`radius` override** is present: the Pi-global `models.json` (located in pi's agent directory, honouring `PI_CODING_AGENT_DIR`) declares a provider with id `radius` whose `oauth` is `"radius"` and whose `baseUrl` is a non-empty string that, normalized as pi normalizes a Radius gateway (a trailing `/v1` removed, `https://` prepended when no `http(s)://` scheme is present, trailing slashes removed), differs from pi's default Radius gateway. pi sessions then use that custom gateway instead of the built-in one. The file SHALL be parsed exactly as pi 1.0.0 parses `models.json`: a leading BOM stripped, then `//` line comments and trailing commas stripped outside string literals, then `JSON.parse` (block comments are NOT stripped). A missing file, a file whose stripped text `JSON.parse` rejects, or a non-object at any level of the path SHALL count as "no override". pi's schema validation is NOT replicated: a file pi would discard as schema-invalid but that carries the override shape SHALL still count as an override (this errs only toward hiding Radius). Every file for which pi's runtime replaces the built-in `radius` with a non-default gateway SHALL count as an override. The check SHALL reflect file edits without a server restart, and SHALL NOT add any other `models.json`-declared provider to the registry.

On pi 1.11.0 with no `radius` override the registry SHALL contain exactly: `anthropic`, `openai` (Sign in with ChatGPT), `openai-codex`, `github-copilot`, `openrouter`, `kimi-coding`, `meta`, `xai`, `radius`, `google-ai-ultra`.

#### Scenario: List available OAuth providers
- **WHEN** a client requests `GET /api/provider-auth/providers`
- **THEN** the server SHALL return a JSON array of `{ id, name, flowType }` for every registry entry, with `name` taken from the provider's OAuth login name

#### Scenario: Adding a new OAuth handler is the only required change
- **WHEN** the pi runtime the server resolves adds a built-in provider with an OAuth login
- **THEN** that id SHALL appear in `GET /api/provider-auth/providers` after a server restart with no change to dashboard source, with `flowType: "device_code"` unless the static hint table names it
- **AND** no separately maintained provider list exists to update

#### Scenario: Anthropic method select is driven generically
- **WHEN** a client starts the `anthropic` login on pi 1.0.0, whose first prompt is a `select` with options `browser` and `copy_code`
- **THEN** the flow SHALL surface that prompt as a pending `select` step with both options
- **AND** answering `browser` SHALL continue the flow to the authorization URL with no Anthropic-specific dashboard code

#### Scenario: radius is listed by default
- **WHEN** the resolved pi runtime defines the built-in `radius` provider with an OAuth login and `models.json` has no `radius` override
- **THEN** `GET /api/provider-auth/providers` SHALL include `{ id: "radius", name: "Radius", flowType: "auth_code", subscription: false }`
- **AND** `GET /api/provider-auth/handlers` SHALL include `radius`

#### Scenario: radius is excluded
- **WHEN** `models.json` contains `{ "providers": { "radius": { "oauth": "radius", "baseUrl": "https://gw.example.com/v1" } } }`
- **THEN** `radius` SHALL NOT appear in `GET /api/provider-auth/providers` or `GET /api/provider-auth/handlers`
- **AND** `POST /api/provider-auth/start` with `{ provider: "radius" }` SHALL return 400

#### Scenario: Override in a pi-accepted non-strict JSON file is honoured
- **WHEN** the override above is written in a `models.json` that carries a leading BOM, `//` comments, or trailing commas (each accepted by pi)
- **THEN** `radius` SHALL be excluded

#### Scenario: Override under a custom agent directory
- **WHEN** `PI_CODING_AGENT_DIR` points at a directory whose `models.json` carries the override and `~/.pi/agent/models.json` does not
- **THEN** `radius` SHALL be excluded

#### Scenario: Default-gateway baseUrl is not an override
- **WHEN** `models.json` declares `radius` with `oauth: "radius"` and `baseUrl: "https://radius.pi.dev/v1"`
- **THEN** `radius` SHALL remain in the registry

#### Scenario: Override edit applies without restart
- **WHEN** the `radius` override is removed from `models.json` while the server runs
- **THEN** the next `GET /api/provider-auth/providers` SHALL include `radius`

#### Scenario: Non-overriding models.json entries leave radius listed
- **WHEN** `models.json` is unparseable by pi (for example it uses a `/* */` block comment), or has `"providers": null`, or declares `radius` without `oauth: "radius"`, or declares a different id with `oauth: "radius"`
- **THEN** `radius` SHALL remain in the registry and the other id SHALL NOT be added

#### Scenario: Removed pi providers do not appear
- **WHEN** the catalogue (`providers_list` from the bridge) reports the union of pi's known providers on pi 0.71+
- **THEN** `google-gemini-cli` and `google-antigravity` SHALL NOT appear in either the catalogue or the handler-id list

#### Scenario: Google AI Ultra is listed as a browser sign-in
- **WHEN** the resolved pi runtime defines the built-in `google-ai-ultra` provider with an OAuth login
- **THEN** `GET /api/provider-auth/providers` SHALL include `{ id: "google-ai-ultra", name: "Google AI Ultra plan", flowType: "auth_code", subscription: true }`

#### Scenario: Google AI Ultra sign-in keeps the link, the terms notice and the paste prompt
- **WHEN** the `google-ai-ultra` login issues its authorization URL, then an `info` notice with a terms link, then a `manual_code` prompt
- **THEN** the flow status SHALL carry the authorization URL, the notice text, the terms link and the pending prompt at the same time

#### Scenario: Provider-specific credential fields are stored and stay private
- **WHEN** a `google-ai-ultra` login returns a credential carrying a `dpopKey`, and a later refresh returns it with a `dpopNonce`
- **THEN** both fields SHALL be stored in `auth.json` unchanged by the dashboard
- **AND** no HTTP response, WebSocket message or log line the server produces SHALL contain the `dpopKey` value

### Requirement: API key provider registry
The server SHALL derive the list of API-key providers from a provider catalogue, NOT from a hardcoded array. The catalogue SHALL be chosen by this precedence:

1. **Bridge catalogue** — the merge of the provider catalogues (`providers_list` messages) most recently received from each connected pi process, held per process; a process's push SHALL replace only that process's catalogue, a process's catalogue SHALL be dropped when its bridge disconnects (the reconnect state sync restores it), and when two processes report the same id the most recently received report SHALL describe it. A push with an empty provider list SHALL NOT replace a held catalogue and SHALL NOT count as held. A real catalogue is never empty (pi always ships built-in providers); the only empty push is from a bridge that has not yet captured its model registry. While a bridge catalogue is held it SHALL be the only source.
2. **Runtime fallback catalogue** — while no bridge catalogue is held, the server SHALL derive a catalogue from its own pi model runtime. This is the same `@earendil-works/pi-coding-agent` runtime that supplies the OAuth registry and `GET /api/models`. The server SHALL read it only through that package's public model-runtime surface and SHALL NOT import `@earendil-works/pi-ai`.
3. **Empty** — while neither is available (no bridge catalogue, and the runtime failed to load, deriving the fallback failed, or `auth.json` exists but cannot be parsed), the API-key portion SHALL be empty. A failure to derive the fallback SHALL NOT fail the status request. The OAuth portion SHALL still be returned.

On a bridge-catalogue miss the server SHALL still proactively send `request_providers` to every connected bridge, whichever source answers the request.

The runtime fallback catalogue SHALL contain one entry per provider the runtime exposes, except providers registered by the global package load (see `package-provider-loading`), which are listed only as package providers:
- `id`: the provider id;
- `displayName`: the provider's display name, or its id when the name is absent;
- `hasOAuth`: `true` iff the provider offers an OAuth login;
- `configured`, `source`, `authLabel`: derived from the runtime's per-provider auth check. That check SHALL NOT refresh OAuth tokens or write any credential.
  - No check result: `configured: false`, no source.
  - Check result reporting an OAuth credential: `configured: false`. A stored OAuth credential is not api-key evidence.
  - Otherwise, if `auth.json` holds a credential for the id: `configured: true`, `source: "stored"`.
  - Otherwise: `configured: true`, `source: "environment"`, and `authLabel` equal to the check's source text when non-empty;
- `envVar`: the first comma-separated name in the auth label that is an environment-variable name (upper-case letters, digits and underscores, starting with a letter) AND is set in the server's own environment; otherwise absent;
- `ambient`: never set. An ambient chain whose auth check names an environment variable (for example Bedrock via `AWS_PROFILE`) therefore reports as an env-var row (`configured`, not `authenticated`) until a bridge catalogue arrives;
- `custom`: `true` for ids configured in the dashboard's own custom-provider configuration (`~/.pi/agent/providers.json`). This matches the bridge catalogue's `custom` flag, so such ids produce no API-key row. While `providers.json` cannot be parsed, no id is marked `custom`.

The fallback catalogue SHALL be derived when a request is served and SHALL NOT be cached as if it were a bridge catalogue. A bridge push SHALL replace it at once. When the bridge catalogue is invalidated (see "Catalogue availability signal"), the fallback SHALL serve again.

A package provider SHALL produce no API-key row; it is listed as a package provider instead (see `package-provider-loading`). A catalogue id is a package provider when the global package load registered it, or when it is not a pi built-in provider, not a `models.json` provider and not `custom`. Every other entry in the selected catalogue SHALL be mapped as follows:

- If the catalogue id collides with a registered OAuth handler's `providerId`, the API-key row SHALL use the suffixed UI id `${id}-api`, the suffixed display name `${displayName} (API Key)`, and an `authJsonKey` equal to the unsuffixed catalogue id.
- If the catalogue id is an OAuth registry entry whose pi provider defines no API-key login (on pi 1.11.0: `openai-codex` and `google-ai-ultra`), the entry SHALL produce an API-key row only when that row would be configured (see "Credential status API"). While the OAuth registry is unavailable this rule does not apply.
- If the catalogue id has no OAuth handler counterpart, the API-key row SHALL use the bare id and bare display name, with `authJsonKey` equal to the id.

The server SHALL pass the catalogue's `envVar` and `ambient` fields straight through to the corresponding `ProviderAuthStatus` rows. When `ambient: true`, the server SHALL force `authenticated: true` and `maskedKey: "(ambient)"` even when `auth.json` has no entry for `authJsonKey`.

#### Scenario: Catalogue from bridge defines the API-key list
- **WHEN** the bridge has pushed `providers_list` containing 25 entries (anthropic, deepseek, fireworks, ...)
- **AND** a client requests `GET /api/provider-auth/status`
- **THEN** the response SHALL include one row per entry, except an unconfigured entry of a sign-in-only provider, with `flowType: "api_key"` for non-OAuth ids and the `<id>-api` suffix for OAuth-collision ids

#### Scenario: OAuth/API-key collision uses suffixed id
- **WHEN** the catalogue contains an entry with `id: "anthropic"` and `hasOAuth: true`
- **AND** the OAuth handler set contains a handler with `providerId: "anthropic"`
- **THEN** the status response SHALL contain two distinct rows: one OAuth row with `id: "anthropic"`, `name: "Anthropic (Claude Pro/Max)"`, `flowType: "auth_code"` (from the handler), and one API-key row with `id: "anthropic-api"`, `name: "Anthropic (API Key)"`, `flowType: "api_key"`, `authJsonKey: "anthropic"`

#### Scenario: Provider with no OAuth uses bare id
- **WHEN** the catalogue contains an entry with `id: "deepseek"`, `hasOAuth: false`
- **THEN** the status response SHALL contain one row with `id: "deepseek"`, `flowType: "api_key"`, `authJsonKey: "deepseek"`

#### Scenario: Env-var hint surfaces from catalogue
- **WHEN** the catalogue's `openai` entry has `envVar: "OPENAI_API_KEY"`
- **THEN** the corresponding row in the status response SHALL include `envVar: "OPENAI_API_KEY"`

#### Scenario: Ambient credentials marked authenticated
- **WHEN** the catalogue's `google-vertex` entry has `ambient: true`
- **THEN** the row SHALL have `authenticated: true`, `ambient: true`, and `maskedKey: "(ambient)"` regardless of `auth.json` contents

#### Scenario: Catalogue not yet received
- **WHEN** the server has not received any `providers_list` from any bridge
- **AND** the server's model runtime loaded and exposes providers including `deepseek` (no OAuth) and `anthropic` (OAuth)
- **AND** `auth.json` is empty
- **THEN** `GET /api/provider-auth/status` SHALL include an unauthenticated API-key row `deepseek` and an API-key row `anthropic-api`, alongside the OAuth rows
- **AND** the server SHALL have proactively sent `request_providers` to all connected bridges

#### Scenario: Key saved against a fallback row is reported
- **WHEN** no bridge catalogue is held and the runtime fallback serves the list
- **AND** an API key for `deepseek` is saved through the API-key CRUD route
- **THEN** the next `GET /api/provider-auth/status` SHALL report the `deepseek` row with `authenticated: true`, `configured: true`, `source: "stored"` and a masked key

#### Scenario: Fallback env-var hint derives from the auth label
- **WHEN** the runtime fallback serves the list
- **AND** `OPENAI_API_KEY` is set in the server's environment and `auth.json` holds nothing for `openai`
- **THEN** the `openai` row SHALL carry `envVar: "OPENAI_API_KEY"`, `configured: true` and `source: "environment"`
- **AND** SHALL NOT be reported `authenticated` (same as an env-var row from the bridge)
- **AND** an unconfigured fallback row SHALL carry no `envVar`

#### Scenario: Fallback derivation failure degrades to an empty api-key portion
- **WHEN** no bridge catalogue is held and listing the runtime's providers throws
- **THEN** `GET /api/provider-auth/status` SHALL respond 200 with the OAuth rows and no api-key rows

#### Scenario: Empty bridge push does not mask the fallback
- **WHEN** no bridge catalogue is held, the runtime fallback is available, and a bridge pushes `providers_list` with an empty provider list
- **THEN** the status response SHALL still be derived from the runtime fallback
- **AND** the server SHALL keep sending `request_providers` on later status requests

#### Scenario: Custom providers are excluded from fallback API-key rows
- **WHEN** the runtime fallback serves the list
- **AND** `~/.pi/agent/providers.json` defines a custom provider `my-llm` that the runtime also exposes
- **THEN** the status response SHALL contain no API-key row for `my-llm`

#### Scenario: Bridge catalogue takes precedence over the fallback
- **WHEN** the runtime fallback was serving the list
- **AND** a bridge pushes a `providers_list` whose entry for the built-in provider `zai` carries `envVar: "ZAI_API_KEY"`, which the fallback entry lacks
- **THEN** the next status response SHALL be derived from the bridge catalogue alone and its `zai` row SHALL carry `envVar: "ZAI_API_KEY"`

#### Scenario: Neither source available
- **WHEN** no bridge catalogue is held and the server's model runtime failed to load
- **THEN** the API-key portion of the status response SHALL be an empty array, the OAuth portion SHALL still be returned, and the server SHALL have proactively sent `request_providers` to all connected bridges

#### Scenario: Extension-registered provider appears
- **WHEN** another pi extension calls `pi.registerProvider("custom-llm", ...)` and the bridge pushes a fresh `providers_list`
- **THEN** the server cache SHALL be updated without any server restart
- **AND** `custom-llm` SHALL be listed as a package provider and SHALL produce no row in `GET /api/provider-auth/status`

#### Scenario: Package-loaded providers are not API-key rows
- **WHEN** the global package load registered `acme-llm` with key `$ACME_API_KEY` on the server runtime and a bridge also reports `acme-llm` as configured from the environment
- **THEN** neither the runtime fallback nor the bridge catalogue SHALL produce an API-key row for `acme-llm` in `GET /api/provider-auth/status`

#### Scenario: Two processes keep their own catalogues
- **WHEN** pi process A and pi process B each push `providers_list`
- **THEN** the bridge catalogue SHALL hold both, and B's push SHALL NOT remove an entry only A reported

#### Scenario: Disconnect drops one process's catalogue
- **WHEN** pi process A's bridge disconnects while process B stays connected
- **THEN** entries only A reported SHALL be dropped and B's SHALL remain

#### Scenario: Sign-in-only provider has no API-key row
- **WHEN** the catalogue lists `google-ai-ultra` and `openai-codex` and nothing is stored for them
- **THEN** the status response SHALL contain their OAuth rows and SHALL NOT contain `google-ai-ultra-api` or `openai-codex-api`

#### Scenario: Key already stored for a sign-in-only provider stays removable
- **WHEN** `auth.json` holds `openai-codex: { type: "api_key", key }`
- **THEN** the status response SHALL contain an `openai-codex-api` row with `configured: true`

### Requirement: API key masking format
When displaying a saved API key in the status response, the server SHALL mask the key by showing the first 5 characters, followed by `...`, followed by the last 3 characters. For keys shorter than 12 characters, the server SHALL return `****` instead.

#### Scenario: Mask a standard-length key
- **WHEN** a provider has a saved key `sk-abc123xyz789`
- **THEN** `maskedKey` SHALL be `sk-ab...789`

#### Scenario: Mask a short key
- **WHEN** a provider has a saved key `shortkey` (8 chars, under 12)
- **THEN** `maskedKey` SHALL be `****`

#### Scenario: Mask an empty key
- **WHEN** a provider has a saved key that is an empty string
- **THEN** the provider SHALL have `authenticated: false` and no `maskedKey`

### Requirement: Credential status API
The server SHALL expose `GET /api/provider-auth/status` returning the authentication status of all providers. For each provider it SHALL return: `id`, `name`, `flowType`, `authenticated` (boolean), and for OAuth providers the `expires` timestamp if authenticated. For API-key providers the response MAY include `envVar` (string, name of the env variable pi-ai consults for this provider) and `ambient` (boolean, true when the provider is configured via an ambient credential chain such as AWS profile or Google ADC). The server SHALL NOT return tokens or secrets.

Each row SHALL additionally carry `configured` (boolean) and, when configured, `source` (the credential's origin as reported by pi's provider catalogue: `"stored"`, `"runtime"`, `"environment"`, `"fallback"`, `"models_json_key"`, or `"models_json_command"`). `configured` answers "does this row hold a credential pi will consider", which `authenticated` does not; whether pi can actually use a stored api-key setup is reported separately as `piReady` (see "Stored settings in the provider status"): `authenticated` reports only a stored credential or an ambient chain, so a provider credentialed by a plain environment variable reports `authenticated: false`. `authenticated` SHALL keep its current meaning for existing consumers.

`configured` SHALL be derived per row kind, from evidence the row itself owns:

- **OAuth row** (`auth_code` / `device_code`): configured when the stored credential for that provider is an OAuth credential.
- **API-key row** (including the `<id>-api` twin emitted alongside an OAuth handler): configured when a stored credential of type `api_key` exists for it — with a key, an `env`, both or neither — OR the provider is ambient, OR the catalogue entry reports it configured with a source that is present and is NOT `"stored"`.

The exclusion of `"stored"` evidence for api-key rows SHALL apply uniformly, not as a special case for the twin: a catalogue entry reports `configured: true, source: "stored"` for **any** stored credential, including an OAuth one, so admitting it would mark a keyless api-key row configured and put a row whose removal destroys an OAuth credential into the connected list. A stored api-key credential is already covered by the row's own stored-credential evidence, which is restricted to type `api_key`, so an OAuth credential never makes an api-key row configured.

An absent `source` SHALL NOT qualify as evidence, because a catalogue may report `configured: true` with no source.

The endpoint SHALL answer `200` with a JSON array whenever `auth.json`'s bytes are readable but are not a JSON plain object; corrupt credential content SHALL NOT produce a `5xx`. Every provider SHALL then be reported `authenticated: false`, which is truthful — no credential is readable.

#### Scenario: Mixed authenticated and unauthenticated providers
- **WHEN** `auth.json` contains credentials for `anthropic` and `openai` but not `github-copilot`
- **THEN** the status response SHALL show `authenticated: true` with `expires` for `anthropic`, `authenticated: true` for `openai` (API key, no expiry), and `authenticated: false` for `github-copilot`

#### Scenario: Environment-credentialed provider reports configured
- **WHEN** `OPENAI_API_KEY` is set, `auth.json` has no `openai` entry, and the catalogue reports `openai` as `{ configured: true, source: "environment" }`
- **THEN** the `openai` row SHALL report `configured: true` and `source: "environment"`

#### Scenario: OAuth-credentialed provider's api-key twin is not configured
- **WHEN** `anthropic` holds a stored OAuth credential, no api-key credential exists, and the catalogue reports `anthropic` as `{ configured: true, source: "stored" }`
- **THEN** the `anthropic` OAuth row SHALL report `configured: true`
- **AND** the `anthropic-api` row SHALL report `configured: false`

#### Scenario: Env-var key on a provider that also has an OAuth handler
- **WHEN** `ANTHROPIC_API_KEY` is set, no credential is stored, and the catalogue reports `anthropic` as `{ configured: true, source: "environment" }`
- **THEN** the `anthropic-api` row SHALL report `configured: true` and `source: "environment"`

#### Scenario: Catalogue reports configured with no source
- **WHEN** a catalogue entry reports `configured: true` with no `source`
- **THEN** the corresponding api-key row SHALL NOT be reported configured on that evidence alone

#### Scenario: OAuth row with a stored api-key credential is not configured
- **WHEN** `auth.json` holds an **api_key** credential under `anthropic` and no OAuth credential
- **THEN** the `anthropic` OAuth row SHALL report `configured: false`
- **AND** the `anthropic-api` row SHALL report `configured: true`

#### Scenario: Stored api key reports configured
- **WHEN** the catalogue holds `openrouter` and `auth.json` holds an api-key credential for `openrouter`
- **THEN** its row SHALL report `configured: true` and `source: "stored"`

#### Scenario: API-key row carries envVar hint
- **WHEN** the catalogue's `mistral` entry has `envVar: "MISTRAL_API_KEY"` and `auth.json` has no `mistral` entry
- **THEN** the `mistral` row in the status response SHALL include `envVar: "MISTRAL_API_KEY"` and `authenticated: false`

#### Scenario: Corrupt auth.json returns 200 with all providers unauthenticated
- **WHEN** `auth.json` is empty or truncated and a client requests `GET /api/provider-auth/status`
- **THEN** the server SHALL respond `200` with a JSON array
- **AND** every row SHALL report `authenticated: false`

#### Scenario: Key-less api-key credential counts as configured
- **WHEN** `auth.json` holds `{ "google-vertex": { "type": "api_key", "env": { "GOOGLE_CLOUD_PROJECT": "rackinspect-prod" } } }`
- **THEN** the `google-vertex` row SHALL report `configured: true` and `source: "stored"`

#### Scenario: OAuth credential still does not configure the api-key twin
- **WHEN** `auth.json` holds an OAuth credential for `anthropic`
- **THEN** the `anthropic-api` row SHALL report `configured: false`

### Requirement: Credentials updated triggers per-session model refresh
When the server persists a credential change (`PUT /api/provider-auth/api-key`, `DELETE /api/provider-auth/:provider`, OAuth callback success, device-code completion, `PUT /api/providers`, `PATCH /api/providers/:name`, `DELETE /api/providers/:name`, `PUT /api/provider-overrides/:provider`), it SHALL broadcast `credentials_updated` to every connected bridge so they reload `auth.json` + `~/.pi/agent/providers.json` and refresh their `ModelRegistry` (which reloads `models.json`). A `PUT /api/provider-overrides/:provider` write SHALL broadcast `credentials_updated` without `refreshProviders`, after refreshing the server model registry. Each bridge SHALL then push a fresh per-session `models_list` (and `providers_list`) which the server forwards to browsers via the existing per-session broadcast.

The server SHALL NOT broadcast `models_refreshed` from any path. The previous design used a global broadcast that wiped every browser's `modelsMap` and re-requested only for the currently-selected session, which left previously-visited sessions in `subscribedRef` with empty dropdowns. The per-session `models_list` channel is self-healing without a wipe (see capability `model-refresh`).

The catalogue cache is a read consumer for `GET /api/provider-auth/status`. A non-empty `providers_list` arrival replaces that pi process's catalogue and is unobserved by browsers, except that a change in the package providers it reports is broadcast as `package_providers_changed` (see `package-provider-loading`). An arrival carrying an empty provider list is ignored (see "API key provider registry") and logged once per session at debug level, so a bridge stuck pushing `[]` is diagnosable — the Settings UI re-fetches after each credential write and during sign-in polling. Its invalidation on last-bridge disconnect is reported through the catalogue-availability signal, not through a browser broadcast.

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
- **THEN** the server SHALL replace that pi process's cached catalogue via `setCatalogueForSession` when the pushed provider list is non-empty, and SHALL keep its previous catalogue when it is empty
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

### Requirement: API key CRUD
The server SHALL expose `PUT /api/provider-auth/api-key` accepting `{ provider, key?, env? }` to save an API key credential, and `DELETE /api/provider-auth/:provider` to remove any credential (OAuth or API key). Both SHALL write to `auth.json` atomically with file locking.

The write SHALL merge with the stored api-key credential for that provider, inside the same lock and with the same refusals as every other credential write:
- `key` given, `env` omitted: the key SHALL be replaced and the stored `env` SHALL be kept.
- `env` given: it is a patch `{ set?, remove? }`. Names in `set` SHALL be written, names in `remove` SHALL be deleted, and every other stored name SHALL be kept. The stored key SHALL be kept unless `key` is also given. A new credential SHALL be stored with no `key` field.
- `key: null`: the stored key SHALL be removed and the stored `env` kept, so a provider can move from an API-key method to a key-less one. `key: null` for a provider with no stored credential, with no `env` `set`, SHALL answer 400 with code `provider_auth.nothing_to_save`. A `remove` naming a variable that is not stored is a no-op.
- neither given, or an `env` patch with nothing in `set` and nothing in `remove`: the server SHALL answer 400 with code `provider_auth.nothing_to_save`; an empty-string `key` SHALL answer 400 with code `provider_auth.key_empty`; a name in both `set` and `remove` SHALL answer 400 with code `provider_auth.env_patch_conflict`. None SHALL write anything.
- a `remove` that names a variable whose `$NAME` or `${NAME}` form appears in the key the credential would hold after the request (the new key when one is given, none after `key: null`, else the stored key) SHALL be refused with 400 and code `provider_auth.env_key_reference` (a conservative textual check; pi's full value grammar is not re-implemented).
- the cross-type refusal below keeps its 409 and code.

Variable names and values SHALL be validated as specified by the `provider-env-config` capability before anything is written. Every successful write, including one that changes only `env`, SHALL trigger the same per-session model refresh as a key write.

A credential write SHALL be **refused** when it would replace an existing credential of a **different type** under the same storage key. Several rows resolve to one storage key — notably an `<id>-api` row and its OAuth sibling both resolve to `<id>` — so without the refusal an api-key save silently destroys a subscription login, and a completed OAuth sign-in silently destroys a stored key. The refusal SHALL apply in both directions, SHALL be reported to the caller rather than swallowed, and SHALL name the existing credential's type and the remove-first path by which the replacement can still be performed deliberately.

The refusal SHALL be enforced at the write path, not only in the user interface, because the write path is reachable by any API client.

**Removal is subject to the same rule.** `DELETE /api/provider-auth/:provider` resolves an `<id>-api` row to the bare id, so a delete addressed to the api-key row would otherwise remove the sibling's OAuth credential. A removal SHALL be refused when the stored credential's type does not match the kind of the row addressed; removing the credential the row actually owns SHALL continue to succeed.

Every refusal — write and removal alike — SHALL carry the single stable machine code `provider_auth.credential_type_conflict`, with `vars` naming the stored credential's type, so the client renders a translated message; English text is retained only as a fallback.

#### Scenario: API-key write over a stored OAuth credential is refused
- **WHEN** `auth.json` holds an OAuth credential for `anthropic` and a client sends `PUT /api/provider-auth/api-key` with `{ provider: "anthropic-api", key: "sk-..." }`
- **THEN** the server SHALL respond `409`
- **AND** the stored OAuth credential SHALL be unchanged
- **AND** the message SHALL name the existing credential's type and the remove-first path

#### Scenario: OAuth completion over a stored API key is refused
- **WHEN** `auth.json` holds an api-key credential for `anthropic` and an OAuth sign-in for `anthropic` completes
- **THEN** the credential SHALL NOT be overwritten
- **AND** the flow SHALL report the refusal on its own surface with the same actionable message

#### Scenario: Remove-first makes the replacement possible
- **WHEN** the existing credential is removed and the write is retried
- **THEN** the write SHALL succeed

#### Scenario: Removing the api-key row does not delete an OAuth credential
- **WHEN** `auth.json` holds an OAuth credential for `anthropic` and a client sends `DELETE /api/provider-auth/anthropic-api`
- **THEN** the removal SHALL be refused
- **AND** the OAuth credential SHALL remain stored

#### Scenario: Removing the credential the row owns succeeds
- **WHEN** `auth.json` holds an api-key credential under `anthropic` and a client sends `DELETE /api/provider-auth/anthropic-api`
- **THEN** the credential SHALL be removed

#### Scenario: Refusal carries a translation code
- **WHEN** a cross-type write or removal is refused
- **THEN** the response SHALL carry `code: "provider_auth.credential_type_conflict"` and `vars` naming the stored credential's type
- **AND** the client SHALL render the translated message for that code rather than the English body text

#### Scenario: Same-type write is unaffected
- **WHEN** an api-key credential is written over an existing api-key credential for the same provider
- **THEN** the write SHALL succeed

#### Scenario: Token refresh is unaffected
- **WHEN** an OAuth token refresh writes a refreshed OAuth credential over the stored OAuth credential
- **THEN** the write SHALL succeed

#### Scenario: Save API key
- **WHEN** a client sends `PUT /api/provider-auth/api-key` with `{ provider: "openai", key: "sk-..." }`
- **THEN** the server SHALL write `{ "openai": { "type": "api_key", "key": "sk-..." } }` to `auth.json` (merging with existing entries) and return `{ ok: true }`

#### Scenario: Saving a key keeps the stored env
- **WHEN** `auth.json` holds `{ "cloudflare-workers-ai": { "type": "api_key", "key": "old", "env": { "CLOUDFLARE_ACCOUNT_ID": "abc" } } }` and a client sends `{ provider: "cloudflare-workers-ai", key: "new" }`
- **THEN** the stored credential SHALL be `{ "type": "api_key", "key": "new", "env": { "CLOUDFLARE_ACCOUNT_ID": "abc" } }`

#### Scenario: Save settings without a key
- **WHEN** no credential is stored for `google-vertex` and a client sends `{ provider: "google-vertex", env: { set: { "GOOGLE_CLOUD_PROJECT": "rackinspect-prod", "GOOGLE_CLOUD_LOCATION": "eu" } } }`
- **THEN** the server SHALL store `{ "type": "api_key", "env": { "GOOGLE_CLOUD_PROJECT": "rackinspect-prod", "GOOGLE_CLOUD_LOCATION": "eu" } }` with no `key` field and return `{ ok: true }`

#### Scenario: Patch keeps unnamed variables
- **WHEN** `auth.json` holds `amazon-bedrock` with `AWS_PROFILE` and `AWS_SECRET_ACCESS_KEY` and a client sends `env: { set: { "AWS_REGION": "eu-central-1" } }`
- **THEN** all three variables SHALL be stored

#### Scenario: Two tabs edit different variables
- **WHEN** one client sets `AWS_REGION` and then another client, working from an older status, sets `HTTPS_PROXY` on the same credential
- **THEN** both variables SHALL be stored

#### Scenario: Remove a variable
- **WHEN** a client sends `env: { remove: ["HTTPS_PROXY"] }`
- **THEN** `HTTPS_PROXY` SHALL be deleted and every other variable kept

#### Scenario: Removing a referenced variable is refused
- **WHEN** the stored key is `$ANTHROPIC_API_KEY` with `env: { "ANTHROPIC_API_KEY": "sk-..." }` and a client sends `env: { remove: ["ANTHROPIC_API_KEY"] }`
- **THEN** the server SHALL answer 400 with code `provider_auth.env_key_reference` and write nothing

#### Scenario: Remove the stored key, keep the settings
- **WHEN** `google-vertex` holds a key and `env` with project and location, and a client sends `{ provider: "google-vertex", key: null }`
- **THEN** the stored credential SHALL keep its `env` and have no `key` field

#### Scenario: Same name set and removed
- **WHEN** a client sends `env: { set: { "AWS_REGION": "eu-central-1" }, remove: ["AWS_REGION"] }`
- **THEN** the server SHALL answer 400 with code `provider_auth.env_patch_conflict` and write nothing

#### Scenario: Nothing to save
- **WHEN** a client sends `{ provider: "openai" }` with neither `key` nor `env`
- **THEN** the server SHALL answer 400 with code `provider_auth.nothing_to_save`

#### Scenario: Env-only write refreshes sessions
- **WHEN** a client saves only an `env` patch
- **THEN** connected sessions SHALL receive the same credentials-updated notification as for a key write

#### Scenario: Corrupt auth.json still refuses the write
- **WHEN** `auth.json` is corrupt and could not be backed up, and a client saves an `env` patch
- **THEN** the write SHALL be refused exactly as a key write is refused

#### Scenario: Remove credential
- **WHEN** a client sends `DELETE /api/provider-auth/anthropic`
- **THEN** the server SHALL remove the `anthropic` key from `auth.json` and return `{ ok: true }`

### Requirement: auth.json atomic write with locking
All writes to `auth.json` SHALL use a lockfile (`auth.json.lock`) with retry logic. If the file does not exist, it SHALL be created with `0600` permissions. Existing owner permission bits SHALL be preserved on update, with group/world bits always cleared (normalized to owner-only), so a legacy wider mode cannot persist. The staged `auth.json.tmp` SHALL have its mode explicitly enforced before the rename, because `writeFileSync`'s `mode` argument applies only at file creation. See change: fix-corrupt-auth-json-500.

The lock helper's own placeholder create — the empty `{}` file written so the lockfile has a target to lock — SHALL also use mode `0600`. Writing it without an explicit mode yields `0666 & ~umask` (typically `0644`), which `writeAuthJson`'s permission-preservation then carries forward to every subsequent write, leaving the credential file group- and world-readable.

Lock acquisition SHALL retry only the lock-already-held condition, for a bounded window of at most 2 seconds for interactive credential writes and removals, and SHALL then fail. The internal OAuth refresh path's lock waits are bounded separately, by "OAuth refresh SHALL coordinate with other auth.json writers" in `model-proxy-credential-routing`. Any other lock or I/O failure (permissions, missing target, unreadable directory) SHALL propagate immediately without consuming the retry window. Waiting for the lock SHALL NOT block the server's event loop: while a write waits, the server SHALL continue to serve HTTP requests and WebSocket frames. See change: fix-provider-auth-lock-contention.

The lock's staleness threshold SHALL be no shorter than the threshold pi uses for the lock it holds across an OAuth network refresh (30 seconds as of pi 0.86.1), and SHALL be defined once in production code and pinned by a test. Liveness is judged from the lockfile mtime only. The dashboard SHALL NOT treat as stale, and SHALL NOT remove, a lock whose mtime is newer than that threshold. A holder that fails to refresh its mtime within the threshold, for example because its event loop stalls, can still be taken over. A compromised lock SHALL NOT raise an uncaught exception or terminate the server process, whenever the compromise is reported. A locked operation that observes its lock compromised before it writes SHALL fail with an error identifying the compromise and SHALL leave `auth.json` unmodified. Any log line about a compromise SHALL carry the error code only. The lock SHALL be held only across a synchronous read-modify-write, and this SHALL be enforced by the lock helper's type, so that an asynchronous callback fails to compile. See change: harden-auth-json-lock-coordination.

#### Scenario: Concurrent write protection
- **WHEN** two write operations occur simultaneously
- **THEN** one SHALL acquire the lock and complete; the other SHALL retry after a delay and then complete without data loss

#### Scenario: Held lock resolves within the bounded window
- **WHEN** a separate process holds the `auth.json` lock while a credential removal is waiting, and releases it early enough that a further retry attempt falls inside the bounded window
- **THEN** that attempt SHALL acquire the lock and the removal SHALL complete successfully, with the credential absent from `auth.json`
- **AND** no error SHALL be surfaced to the caller

#### Scenario: Waiting for the lock leaves the server responsive
- **WHEN** a credential write is waiting for a lock held by another process
- **THEN** the server SHALL answer `GET /api/health` while that wait is still in progress, at p95 under 200 ms
- **AND** the wait SHALL yield to the event loop between attempts rather than blocking it

#### Scenario: Bounded window is exhausted
- **WHEN** the `auth.json` lock stays held for longer than the bounded window during an interactive credential write
- **THEN** the write SHALL fail without modifying `auth.json`

#### Scenario: Non-contention lock errors are not retried
- **WHEN** lock acquisition fails for a reason other than the lock being held — for example the lock directory is not writable
- **THEN** the operation SHALL fail immediately, without consuming the retry window

#### Scenario: New file creation
- **WHEN** `auth.json` does not exist and a credential is saved
- **THEN** the file SHALL be created with mode `0600` (owner read/write only)

#### Scenario: Lock placeholder create is 0600
- **WHEN** `auth.json` does not exist and any locked operation runs, causing the lock helper to pre-create the file
- **THEN** the pre-created file SHALL have mode `0600`
- **AND** the credential file written afterwards SHALL retain mode `0600`

#### Scenario: A lock held across a slow pi refresh is not stolen
- **WHEN** another process holds the `auth.json` lock and its lockfile mtime is between 10 and 30 seconds old, as during a pi OAuth refresh that has not yet reached its next mtime update
- **THEN** a dashboard credential write SHALL treat the lock as held, not stale
- **AND** the lockfile SHALL still exist, owned by the other process, after the dashboard write fails its bounded window

#### Scenario: A genuinely orphaned lock is reclaimed
- **WHEN** the `auth.json` lockfile mtime is older than the staleness threshold and no process is refreshing it
- **THEN** the next dashboard credential write SHALL take the lock over and complete

#### Scenario: Lock compromise reported after release does not crash
- **WHEN** proper-lockfile reports the dashboard's lock compromised from its update timer after the locked operation has already completed
- **THEN** no uncaught exception or unhandled rejection SHALL be raised and the server process SHALL keep running
- **AND** the completed operation's result SHALL stand

#### Scenario: Lock compromise fails the write without crashing
- **WHEN** the dashboard's lock is reported compromised after acquisition but before its read-modify-write runs
- **THEN** that operation SHALL reject with an error identifying the compromise
- **AND** `auth.json` SHALL be byte-identical to its prior content
- **AND** no uncaught exception or unhandled rejection SHALL be raised, and the server process SHALL keep running

### Requirement: Bridge notification on credential change
After any credential write (OAuth save, API key save, credential removal, or a single-provider create/update/delete of a custom endpoint in `providers.json`), the server SHALL broadcast a `credentials_updated` message to all connected pi sessions via the pi WebSocket gateway.

#### Scenario: Single-provider custom-endpoint write triggers bridge notification
- **WHEN** a custom endpoint is created, updated, or deleted through a single-provider write
- **THEN** the server SHALL send `{ type: "credentials_updated" }` to all connected bridge extensions

#### Scenario: OAuth login triggers bridge notification
- **WHEN** a user completes OAuth login for Anthropic
- **THEN** the server SHALL send `{ type: "credentials_updated" }` to all connected bridge extensions via the pi gateway

### Requirement: Server exposes registered handler ids

The server SHALL expose `GET /api/provider-auth/handlers` returning `{ ids: string[] }` — the list of provider ids the dashboard can drive a login flow for, equal to the OAuth provider registry's id set. Distinct from the catalogue (the union of pi's providers): a catalogue id absent from `ids` is an OAuth provider the UI knows about but the dashboard cannot complete a login for. This endpoint imposes no rendering obligation on the UI.

#### Scenario: Default handler ids
- **WHEN** the server starts against pi 1.11.0 and `models.json` has no `radius` override
- **THEN** `GET /api/provider-auth/handlers` returns `{ ids }` containing exactly `anthropic`, `openai`, `openai-codex`, `github-copilot`, `openrouter`, `kimi-coding`, `meta`, `xai`, `radius`, `google-ai-ultra` in any order

#### Scenario: Handler ids under a radius override
- **WHEN** the server runs against pi 1.11.0 and `models.json` carries a `radius` override
- **THEN** `GET /api/provider-auth/handlers` returns the default ids without `radius`

#### Scenario: Catalogue lists provider not in handlers
- **WHEN** the bridge has pushed a catalogue containing `{ id: "custom-llm", hasOAuth: true }` (e.g. from `pi.registerProvider({ oauth: ... })`)
- **AND** `GET /api/provider-auth/handlers` returns ids without `custom-llm`
- **THEN** `GET /api/provider-auth/status` SHALL NOT emit `custom-llm` as an OAuth row, because OAuth rows are built from the registry only
- **AND** `POST /api/provider-auth/start` for `custom-llm` SHALL return 400 with `error: "Unknown OAuth provider: custom-llm"`

### Requirement: auth.json corrupt-content recovery
Reading `auth.json` SHALL NOT fail because of its *content*. When the file's bytes are readable but do not parse as a JSON **plain object** — empty file, truncated JSON, `null`, an array, or a scalar — the server SHALL treat the credential set as empty (`{}`) and SHALL quarantine the bad bytes.

A leading UTF-8 BOM SHALL be stripped before parsing, so a BOM-prefixed but otherwise valid file is NOT classified as corrupt.

Quarantine SHALL copy the bad bytes to `auth.json.corrupt-<stamp>` in the same directory and SHALL NOT rename, move, truncate, or delete `auth.json`. `<stamp>` SHALL be `YYYYMMDDTHHMMSSsssZ` with no `:` character, so the name is valid on NTFS. The copy SHALL be created with the exclusive `wx` flag and mode `0600`; on `EEXIST` a numeric `-1`, `-2`, … suffix SHALL be appended so an existing backup is never overwritten.

The server SHALL log one line naming the quarantine path and the reason. The log line, the backup filename, and any HTTP error body SHALL NOT contain credential material.

Failures to *read the bytes at all* (`EACCES`, `EISDIR`, `EMFILE`, Windows `EPERM`/`EBUSY`) are NOT corrupt-content conditions and SHALL still throw. `ENOENT` SHALL keep its existing meaning: `{}`, no quarantine, no log.

#### Scenario: Empty auth.json yields an empty credential set
- **WHEN** `auth.json` exists and is zero bytes
- **THEN** the read SHALL return `{}` without throwing
- **AND** a copy of the file SHALL be written to `auth.json.corrupt-<stamp>` with mode `0600`
- **AND** `auth.json` SHALL still exist with its original bytes

#### Scenario: Truncated JSON is quarantined
- **WHEN** `auth.json` contains `{"anthropic": {"type": "oauth", "refr`
- **THEN** the read SHALL return `{}` without throwing
- **AND** the quarantine copy SHALL contain those exact bytes

#### Scenario: Valid JSON that is not a plain object is corrupt
- **WHEN** `auth.json` contains `null`, `[]`, or `42`
- **THEN** the read SHALL return `{}` without throwing and SHALL quarantine the bytes

#### Scenario: BOM-prefixed valid JSON is not corrupt
- **WHEN** `auth.json` contains a UTF-8 BOM followed by `{"openai":{"type":"api_key","key":"sk-x"}}`
- **THEN** the read SHALL return the `openai` credential
- **AND** no quarantine file SHALL be created

#### Scenario: Quarantine filename contains no colon
- **WHEN** any quarantine occurs
- **THEN** the created filename SHALL match `auth.json.corrupt-<stamp>` where `<stamp>` contains no `:` character

#### Scenario: Existing backup is never overwritten
- **WHEN** a quarantine target name already exists on disk
- **THEN** the server SHALL create `auth.json.corrupt-<stamp>-1` (then `-2`, …) instead of overwriting it

#### Scenario: Unreadable file still throws
- **WHEN** `readFileSync` on `auth.json` fails with `EACCES`
- **THEN** the read SHALL throw and SHALL NOT create a quarantine file

#### Scenario: Missing file is not a corruption
- **WHEN** `auth.json` does not exist
- **THEN** the read SHALL return `{}`, SHALL NOT create a quarantine file, and SHALL NOT log a quarantine line

#### Scenario: Quarantine is deduplicated by content
- **WHEN** the same corrupt bytes are read repeatedly within one process
- **THEN** exactly one quarantine copy SHALL be created for those bytes
- **AND** dedup identity SHALL be a hash of the bytes, not the file's size and mtime

#### Scenario: A failed quarantine copy is retried, not latched
- **WHEN** a quarantine copy fails and the same corrupt bytes are read again
- **THEN** the server SHALL attempt the copy again

#### Scenario: Read path swallows a quarantine failure
- **WHEN** the bytes are corrupt and the quarantine copy cannot be written
- **THEN** the read SHALL still return `{}` without throwing

### Requirement: Credential writes refuse to clobber un-backed-up bytes
A credential write (`writeCredential`, `removeCredential`) SHALL re-read `auth.json` while holding the lock, using a checked read that reports whether the content was corrupt and whether a recoverable copy exists on disk.

When the content is corrupt AND no recoverable copy exists, the write SHALL throw and SHALL persist nothing — the only path that can destroy the bytes is the only path allowed to fail. When the content is corrupt AND a recoverable copy exists, the write SHALL proceed against an empty credential set.

A quarantine **dedup hit** SHALL count as a recoverable copy existing: the flag means "a backup of these exact bytes is on disk", NOT "this call performed the copy". Otherwise the repair flow deadlocks — the mount-time read quarantines the bytes, and every later write, re-reading the still-corrupt file, would refuse forever.

#### Scenario: Write refuses when the backup could not be made
- **WHEN** `auth.json` is corrupt and the quarantine copy fails
- **AND** a client saves an API key
- **THEN** the write SHALL throw, `auth.json` SHALL be byte-identical to before, and no credential SHALL be persisted

#### Scenario: Write proceeds when the backup exists
- **WHEN** `auth.json` is corrupt and a quarantine copy was written successfully
- **AND** a client saves an API key for `openai`
- **THEN** `auth.json` SHALL be replaced with a file containing only the `openai` credential
- **AND** the pre-corruption bytes SHALL remain readable in the quarantine file

#### Scenario: Repair flow is not deadlocked by a dedup hit
- **GIVEN** a prior read already quarantined the corrupt bytes and recorded them as backed up
- **WHEN** a client saves an API key and the write re-reads the same still-corrupt `auth.json`
- **THEN** the write SHALL proceed (the dedup hit counts as backed up) and SHALL NOT throw

#### Scenario: Quarantine happens under the lock on the write path
- **WHEN** a write encounters corrupt content that no prior read had quarantined
- **THEN** the quarantine copy SHALL be attempted while the write lock is held, before any replacement of `auth.json`

### Requirement: Credential removal reports a refusal to the client
`DELETE /api/provider-auth/:provider` SHALL map any write failure — a refusal to clobber un-backed-up bytes, or an exhausted lock-contention window — to a JSON body carrying an `error` string describing the reason, matching the shape `PUT /api/provider-auth/api-key` already returns, so the Settings UI can display why the operation failed instead of a generic fallback. The response SHALL NOT fall through to the framework's generic `Internal Server Error` body, and the `error` string SHALL NOT contain credential material. See change: fix-provider-auth-lock-contention.

#### Scenario: Refused delete surfaces a reason
- **WHEN** a client sends `DELETE /api/provider-auth/anthropic` and the write refuses because the bytes could not be backed up
- **THEN** the response SHALL be `500` with a body including an `error` string naming the reason
- **AND** the body SHALL NOT contain credential material

#### Scenario: Lock-contention exhaustion surfaces a reason
- **WHEN** a client sends `DELETE /api/provider-auth/anthropic` and the lock stays held past the bounded window
- **THEN** the response SHALL be `500` with an `error` string identifying lock contention as the cause — the underlying lock error's own message SHALL be passed through rather than replaced by a generic phrase
- **AND** the body SHALL NOT be the framework's generic `Internal Server Error` message
- **AND** the body SHALL NOT contain credential material

### Requirement: Catalogue availability signal

API-key rows in the credential status response come from a bridge catalogue when one is held, otherwise from the runtime fallback catalogue (see "API key provider registry"). The server SHALL expose `GET /api/provider-auth/catalogue-ready` returning `{ ready: boolean, fallback: boolean }`, so a client can tell three cases apart: "no credentials", "the api-key list is the server's built-in fallback", and "the api-key provider list is unavailable".

- `ready` SHALL be `true` iff a bridge catalogue is held. Its meaning is unchanged.
- `fallback` SHALL be `true` iff `ready` is `false` and the runtime fallback catalogue holds at least one entry that is not `custom`, i.e. at least one api-key row can be derived from it. `fallback` SHALL be `false` whenever `ready` is `true`.

The endpoint SHALL wait for the same provider-registry readiness as `GET /api/provider-auth/status` before it answers. During server start-up it SHALL therefore not report `fallback: false` merely because the runtime has not finished loading.

The route SHALL carry a route-tier entry and SHALL be bound in the MCP tool manifest or explicitly denylisted, on the same terms as every other `/api/*` route. The `fallback` field is additive: a client that reads only `ready` keeps its previous behaviour.

The held bridge catalogue SHALL be invalidated when the last bridge disconnects. Without that invalidation the signal reports ready forever after the first push and is therefore false.

The signal SHALL NOT be carried as a field of `GET /api/provider-auth/status`, whose body is a bare array that clients pin, nor as a response header.

#### Scenario: No catalogue has been pushed
- **WHEN** no pi session has pushed a catalogue since server start
- **AND** the server's model runtime loaded and exposes providers
- **THEN** the endpoint SHALL report `{ ready: false, fallback: true }`

#### Scenario: No catalogue has been pushed and the runtime is unavailable
- **WHEN** no pi session has pushed a catalogue since server start
- **AND** the server's model runtime failed to load
- **THEN** the endpoint SHALL report `{ ready: false, fallback: false }`

#### Scenario: Api-key rows disappear while the catalogue is unavailable
- **WHEN** no bridge catalogue is held, the runtime failed to load, and `auth.json` holds an api-key credential for `openrouter`
- **THEN** `GET /api/provider-auth/status` SHALL emit no api-key row for `openrouter`
- **AND** the row SHALL reappear once a session pushes a catalogue
- **NOTE** while the runtime fallback is available, the `openrouter` api-key row SHALL be emitted from it instead

#### Scenario: Catalogue available
- **WHEN** a connected session has pushed a non-empty catalogue
- **THEN** the endpoint SHALL report `{ ready: true, fallback: false }`

#### Scenario: Request during runtime start-up
- **WHEN** the endpoint is requested before the server's model runtime has finished loading, and the runtime then loads successfully
- **THEN** the response SHALL be sent after loading completes and SHALL report `fallback: true`

#### Scenario: Last bridge disconnects
- **WHEN** a catalogue has been pushed and then the last bridge disconnects
- **THEN** the endpoint SHALL report `ready: false`
- **AND** SHALL report `fallback: true` when the runtime fallback is available

#### Scenario: Status response shape is unchanged
- **WHEN** a client requests `GET /api/provider-auth/status`
- **THEN** the body SHALL remain a bare JSON array with no added envelope

### Requirement: Flow start

The server SHALL expose `POST /api/provider-auth/start` with body `{ provider, enterpriseDomain? }` that starts the pi runtime's OAuth login for that provider and answers once the flow has produced its first user-facing step. PKCE, state, authorization URLs, the localhost callback listener, device-code polling, and the code-for-token exchange are owned by the runtime's flow; the server SHALL NOT construct any of them. The response SHALL be the flow's status (see "Flow status") including `flowId`. When the flow publishes an authorization URL the server SHALL open it in the local browser where one is available. When `enterpriseDomain` is supplied it SHALL be used to answer the flow's first free-text prompt without that prompt ever being reported as pending.

#### Scenario: Start Anthropic
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "anthropic" }`
- **THEN** the server SHALL return HTTP 200 with `flowId`, `authUrl`, and `pending: { kind: "manual_code", ... }` in the same response

#### Scenario: Start OpenAI Codex
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "openai-codex" }`
- **THEN** the server SHALL return HTTP 200 with `flowId` and `pending: { kind: "select", options }` naming the browser and device-code login methods, and no `authUrl` yet

#### Scenario: Start Radius
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "radius" }` and no `models.json` override
- **THEN** the server SHALL return HTTP 200 with `flowId` and `pending: { kind: "select", options }` whose option ids are `browser` and `device-code`, with no Radius-specific dashboard code involved
- **AND** answering `device-code` SHALL move the flow to `pending: { kind: "device_code", userCode, verificationUri, ... }`
- **AND** on completion the credential SHALL be persisted under key `radius` exactly as the runtime's flow returned it
- **AND** when the user answers `browser` while Radius's usual callback port is bound by another process, the flow SHALL continue on a free port (pi 1.11.0) and report an authorization URL together with a pending `manual_code` prompt for the pasted address

#### Scenario: Start GitHub Copilot with an enterprise domain
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "github-copilot", enterpriseDomain: "" }`
- **THEN** the server SHALL return HTTP 200 with `flowId` and `pending: { kind: "device_code", userCode, verificationUri, intervalSeconds, expiresInSeconds }`
- **AND** no `text` prompt SHALL have been reported as pending

#### Scenario: Start GitHub Copilot without an enterprise domain
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "github-copilot" }` and no `enterpriseDomain`
- **THEN** the server SHALL return HTTP 200 with `pending: { kind: "text", message, placeholder }` for the enterprise-domain question

#### Scenario: Start a device-code provider
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider }` for any of `kimi-coding`, `meta`, `xai`
- **THEN** the server SHALL return HTTP 200 with `pending: { kind: "device_code", ... }` with no provider-specific dashboard code involved

#### Scenario: Start OpenRouter
- **WHEN** a client requests `POST /api/provider-auth/start` with `{ provider: "openrouter" }`
- **THEN** the server SHALL return HTTP 200 with `authUrl` and `pending.kind: "manual_code"`
- **AND** on completion the persisted credential SHALL be whatever the runtime's OpenRouter flow returned, written under key `openrouter`

#### Scenario: Second start for the same provider supersedes the first
- **WHEN** a client starts a flow for `anthropic` while an earlier `anthropic` flow is still pending
- **THEN** the earlier flow SHALL be cancelled (its listener closed) before the new one starts, the new start SHALL return HTTP 200, and the earlier flow SHALL report `status: "error", error: "Cancelled"`

#### Scenario: Callback port already bound
- **WHEN** a flow fails before its first user-facing step because its localhost callback port is already in use by something the server does not own, and pi has no other port to fall back to
- **THEN** `POST /api/provider-auth/start` SHALL return HTTP 500 with `{ error }` naming the port, and no flow SHALL remain pending

#### Scenario: Provider does not respond
- **WHEN** the flow produces neither a user-facing step nor a failure within 15 seconds of start
- **THEN** the server SHALL abort the flow and return HTTP 504 with `{ error: "Provider did not respond" }`

#### Scenario: Unknown or excluded provider
- **WHEN** a client requests `POST /api/provider-auth/start` with a provider id not in the registry (including `radius` while `models.json` overrides it, `google-gemini-cli`, `google-antigravity`, and api-key-only ids)
- **THEN** the server SHALL return HTTP 400 with `{ error: "Unknown OAuth provider: <id>" }`

### Requirement: Flow status

The server SHALL expose `GET /api/provider-auth/flow/:flowId` for every flow started by `start`, for every package provider sign-in, and for every flow a dashboard plugin started through the plugin OAuth flow seam. Serving plugin flows SHALL NOT wait for the LLM provider registry. The response SHALL contain `flowId`, `provider`, `status` (`"pending" | "complete" | "error" | "expired"`), `authUrl` when the flow has published one (retained for the life of the flow) with its `authInstructions` if any, `message` (the most recent progress or info text from the flow, if any), `links` (the most recent info event's links, if any), `error` when `status` is `"error"`, and `pending` describing what the client must render or answer next:

- `{ kind: "device_code", userCode, verificationUri, intervalSeconds?, expiresInSeconds? }`
- `{ kind: "manual_code", message, placeholder? }`
- `{ kind: "text", message, placeholder? }`
- `{ kind: "secret", message, placeholder? }`
- `{ kind: "select", message, options: { id, label, description? }[] }`

`pending` SHALL be absent when the flow is waiting on the provider (callback / poll) with nothing for the user to answer, and when `status` is not `"pending"`. The response SHALL NEVER return a submitted value as such. For a package sign-in, a value submitted to a `text`, `secret` or `manual_code` prompt SHALL be withheld from the flow-supplied texts (`message`, `pending` texts and options, `authInstructions`, `error`), and a value submitted to a `secret` prompt also from `authUrl`, `links` and `verificationUri`. Flow ids SHALL be unguessable (UUID v4).

#### Scenario: Auth-code flow reports link and paste prompt together
- **WHEN** an Anthropic flow has published its authorization URL and asked for a pasted code
- **THEN** `GET /api/provider-auth/flow/:flowId` SHALL return `status: "pending"`, `authUrl`, and `pending: { kind: "manual_code", ... }` in the same response

#### Scenario: Codex select answered with browser
- **WHEN** a Codex flow's `select` prompt has been answered with the browser method
- **THEN** a subsequent `GET /api/provider-auth/flow/:flowId` SHALL report `authUrl` and `pending.kind: "manual_code"`

#### Scenario: Completion
- **WHEN** the runtime's flow resolves with a credential
- **THEN** the server SHALL persist it to `auth.json` under the provider id via the existing locked, backed-up write path, notify bridges, and `GET /api/provider-auth/flow/:flowId` SHALL report `status: "complete"` with no `pending`

#### Scenario: Plugin flow completion
- **WHEN** a plugin-started flow resolves with a credential
- **THEN** the server SHALL hand the credential to the plugin's persist callback instead of writing `auth.json`, SHALL NOT notify bridges, and `GET /api/provider-auth/flow/:flowId` SHALL report `status: "complete"` with no `pending`

#### Scenario: Device code expires
- **WHEN** a device code's `expiresInSeconds` elapses without authorization and the runtime's flow gives up
- **THEN** `GET /api/provider-auth/flow/:flowId` SHALL report `status: "expired"` (derived from the elapsed deadline, not from the runtime's error text) until the flow is pruned

#### Scenario: Credential write refused after a successful exchange
- **WHEN** a built-in provider's flow started by `start` resolves with an OAuth credential for a provider whose `auth.json` entry is an api-key credential
- **THEN** the flow SHALL report `status: "error"` with the write path's conflict message, and `auth.json` SHALL be unchanged

#### Scenario: Unknown flow id
- **WHEN** a client requests `GET /api/provider-auth/flow/:flowId` with an id that was never issued or was pruned
- **THEN** the server SHALL return HTTP 404 with `{ error: "Invalid or expired flow" }`

#### Scenario: Flow failure surfaces the flow's own message
- **WHEN** the runtime's flow rejects (provider error, state mismatch, denied consent)
- **THEN** `GET /api/provider-auth/flow/:flowId` SHALL report `status: "error"` and `error` equal to the flow's error message

#### Scenario: Secret prompt is reported as secret
- **WHEN** a flow asks `prompt({ type: "secret", message: "Enter API key" })`
- **THEN** `GET /api/provider-auth/flow/:flowId` SHALL report `pending: { kind: "secret", message: "Enter API key" }`

#### Scenario: Built-in flows keep their prompt text
- **GIVEN** a Codex flow whose `select` was answered `browser`
- **WHEN** its next `manual_code` prompt says "Complete login in your browser, or paste…"
- **THEN** `pending.message` SHALL be reported unchanged

#### Scenario: Echoed answer withheld from progress text
- **GIVEN** a package sign-in whose login reports progress "Checking sk-test-123" after the user submitted `sk-test-123` to a `secret` prompt
- **WHEN** a client reads the flow status
- **THEN** `message` SHALL NOT contain `sk-test-123`

### Requirement: Flow input

The server SHALL expose `POST /api/provider-auth/flow/:flowId/input` with body `{ value: string }` that answers the flow's currently pending prompt. For `manual_code` the value is a pasted authorization code or full redirect URL; for `text` it is the free-text answer; for `select` it is an option `id`. The submitted value SHALL be handed to the runtime's flow unchanged and SHALL NOT be logged, persisted, or echoed in any response. Validation of the value (state check, option membership, domain format) is owned by the flow; its rejection surfaces as `status: "error"` on the next status read.

#### Scenario: Pasted redirect URL completes a remote sign-in
- **WHEN** a client whose browser cannot reach the server's localhost callback submits the full redirect URL to `POST /api/provider-auth/flow/:flowId/input`
- **THEN** the server SHALL return HTTP 202 `{ ok: true }`
- **AND** the flow SHALL exchange the code, the credential SHALL be persisted under the provider id, and the flow SHALL report `status: "complete"`

#### Scenario: Select answered
- **WHEN** a client submits `{ value: "<option id>" }` while `pending.kind` is `"select"`
- **THEN** the server SHALL return HTTP 202 and the flow SHALL advance to the chosen method's next prompt or event

#### Scenario: Text answered
- **WHEN** a client submits `{ value: "company.ghe.com" }` while `pending.kind` is `"text"` on a GitHub Copilot flow
- **THEN** the server SHALL return HTTP 202 and the next status read SHALL report `pending.kind: "device_code"` with a `verificationUri` on that domain

#### Scenario: No prompt pending
- **WHEN** a client submits input while the flow has no answerable prompt — no `pending`, or `pending.kind` is `"device_code"`
- **THEN** the server SHALL return HTTP 409 with `{ error: "No input pending for this flow" }`

#### Scenario: State mismatch is the flow's verdict
- **WHEN** a pasted redirect URL carries a `state` that does not match the flow's
- **THEN** the input endpoint SHALL still return HTTP 202, and the next `GET /api/provider-auth/flow/:flowId` SHALL report `status: "error"` with the flow's mismatch message

### Requirement: Flow cancel

The server SHALL expose `DELETE /api/provider-auth/flow/:flowId`, which aborts the runtime's flow — rejecting any pending prompt, closing any callback listener, and stopping any poll — and marks the flow `status: "error"` with `error: "Cancelled"`. Server shutdown SHALL abort every pending flow the same way.

#### Scenario: Cancel mid-poll reports Cancelled
- **WHEN** a client cancels a device-code flow that is polling with no prompt pending
- **THEN** the flow SHALL report `status: "error", error: "Cancelled"` — not the runtime's own cancellation message

#### Scenario: Cancel releases the callback port
- **WHEN** a client cancels a pending Anthropic flow whose paste prompt is outstanding
- **THEN** the server SHALL return HTTP 204, the flow SHALL report `status: "error", error: "Cancelled"` within 1 second, and a subsequent `POST /api/provider-auth/start` for `anthropic` SHALL succeed without a port-in-use error

#### Scenario: Cancel unknown flow
- **WHEN** a client cancels a flow id that was never issued or was pruned
- **THEN** the server SHALL return HTTP 404

### Requirement: Flow lifetime and pruning

A flow SHALL live at least 10 minutes from start; when the flow publishes a device code the lifetime SHALL extend to at least `expiresInSeconds + 60` seconds from that event. Pruning SHALL run on every provider-auth request and at least once a minute. A pruned flow that is still pending SHALL be aborted (as in "Flow cancel") before it is forgotten, so no listener or poll outlives its record.

#### Scenario: Long device code outlives the default lifetime
- **WHEN** a device-code flow reports `expiresInSeconds: 900`
- **THEN** `GET /api/provider-auth/flow/:flowId` SHALL still return the flow 12 minutes after start

#### Scenario: Pruning aborts a live flow
- **WHEN** an auth-code flow is pruned while its callback listener is still open
- **THEN** the listener SHALL be closed and a subsequent start for the same provider SHALL not fail with a port-in-use error

### Requirement: OAuth implementation is resolved from the pi runtime dependency

The server SHALL obtain the OAuth provider definitions from `@earendil-works/pi-coding-agent`'s public model-runtime surface, never by importing `@earendil-works/pi-ai` directly or reaching into either package's internal file layout. Test code that asserts parity between a dashboard constant or predicate and pi's internal behaviour (a drift test) MAY read pi's internal files; server runtime code SHALL NOT. `packages/server` SHALL declare `@earendil-works/pi-coding-agent` at `^<piCompatibility.minimum>` (`^1.11.0`; see pi-core-version-check), and every other place the repository pins that version (`piCompatibility.minimum`, `piCompatibility.recommended`, the workspace override, the docker image, and the release-dependency gate's own minimum) SHALL agree. On first use the server SHALL verify the runtime exposes provider definitions and that at least one carries an OAuth login; on failure it SHALL log the resolved package version, keep serving every other route, and report the failure in `GET /api/health` so the UI can explain why sign-in is unavailable.

#### Scenario: Correct copy resolved
- **WHEN** the workspace also contains an older hoisted `@earendil-works/pi-ai` without OAuth provider definitions
- **THEN** the server SHALL still build the registry from the copy `@earendil-works/pi-coding-agent` was built against, and the registry SHALL include `meta`

#### Scenario: Runtime surface missing is diagnosable
- **WHEN** the resolved pi-coding-agent copy does not expose provider definitions with OAuth logins
- **THEN** `GET /api/provider-auth/handlers` SHALL return `{ ids: [] }`, `GET /api/health` SHALL carry a non-empty `providerAuth.error` whose text includes the resolved pi-coding-agent version, every provider without a stored OAuth credential SHALL appear in `GET /api/provider-auth/status` as an api-key row under its bare id, and no other route SHALL be affected

#### Scenario: Version pins agree
- **WHEN** the release-dependency gate runs
- **THEN** all governed pins SHALL resolve `@earendil-works/pi-coding-agent` to the same version, equal to `piCompatibility.minimum` (`1.11.0`) and not below the gate's own minimum, and the gate SHALL pass

#### Scenario: Drift test may read pi internals
- **WHEN** a dashboard test asserts that the server's `RADIUS_MCP_URL` constant equals pi's internal value
- **THEN** the test MAY resolve pi's internal module by walking `node_modules`, and no server runtime module SHALL import it

### Requirement: Permanent-key OAuth credentials report no expiry

When a stored OAuth credential has an empty or absent `refresh` token (a permanent key obtained via an OAuth handshake, as OpenRouter issues), `GET /api/provider-auth/status` SHALL emit `expires: null` for that row instead of the stored number, so clients apply one null-check rather than provider-specific knowledge. The shared status type SHALL admit `null` for `expires`.

#### Scenario: OpenRouter status row
- **WHEN** `auth.json` holds `openrouter: { type: "oauth", access, refresh: "", expires }`
- **THEN** the `openrouter` row in `GET /api/provider-auth/status` SHALL have `authenticated: true` and `expires: null`

#### Scenario: Refreshable credential unchanged
- **WHEN** `auth.json` holds an OAuth credential with a non-empty `refresh`
- **THEN** the status row SHALL carry the stored `expires` number as before

### Requirement: Stored OAuth credentials are visible without a registry entry

`GET /api/provider-auth/status` SHALL emit an OAuth row for every `auth.json` entry of `type: "oauth"`, whether or not its id is in the OAuth registry, except an id that is a package provider (see `package-provider-loading`), whose stored credential is reported on its package provider entry instead, and `DELETE /api/provider-auth/:provider` SHALL treat such an id as an OAuth row. A row whose id is not in the registry is connected but not re-loginable from the dashboard.

#### Scenario: Credential written by pi for an unregistered provider
- **WHEN** `auth.json` holds `some-future-provider: { type: "oauth", ... }` and the registry does not list that id
- **THEN** `GET /api/provider-auth/status` SHALL list `some-future-provider` as an OAuth row with `authenticated: true`, and `DELETE /api/provider-auth/some-future-provider` SHALL remove it

#### Scenario: Registry failure keeps connected providers visible
- **WHEN** the registry could not be built (see "OAuth implementation is resolved from the pi runtime dependency") and `auth.json` holds an `anthropic` OAuth credential
- **THEN** the `anthropic` OAuth row SHALL still appear as connected and SHALL be removable, while `POST /api/provider-auth/start` for `anthropic` returns 400

#### Scenario: Package provider's stored sign-in is not a Connected row
- **WHEN** `auth.json` holds `acme-llm: { type: "oauth", ... }` and `acme-llm` is a package provider
- **THEN** `GET /api/provider-auth/status` SHALL NOT list `acme-llm`, and its package provider entry SHALL report a stored credential

### Requirement: New OAuth ids participate in api-key twin naming

Because the OAuth registry now includes `openrouter`, `kimi-coding`, `meta`, `xai` and `radius`, the existing collision rule (an api-key row whose catalogue id matches an OAuth id takes the `<id>-api` UI id) SHALL apply to those ids exactly as it does to `anthropic`. While `radius` is excluded by a `models.json` override and `auth.json` holds no `radius` OAuth credential, `radius` is not an OAuth id and its api-key row SHALL keep the bare id; a stored `radius` OAuth credential keeps it an OAuth id (see "Stored OAuth credentials are visible without a registry entry") and the twin naming applies.

#### Scenario: Stored OpenRouter API key surfaces as the twin row
- **WHEN** `auth.json` holds `openrouter: { type: "api_key", key }` and the catalogue lists `openrouter`
- **THEN** `GET /api/provider-auth/status` SHALL emit an `openrouter` OAuth row with `authenticated: false` and an `openrouter-api` api-key row with `authenticated: true`

#### Scenario: RADIUS_API_KEY surfaces as the Radius twin row
- **WHEN** `RADIUS_API_KEY` is set, `auth.json` has no `radius` entry, and the catalogue reports `radius` as `{ configured: true, source: "environment", envVar: "RADIUS_API_KEY" }`
- **THEN** `GET /api/provider-auth/status` SHALL emit a `radius-api` row named "Radius (API Key)" with `configured: true`, `source: "environment"` and `envVar: "RADIUS_API_KEY"`, and a `radius` OAuth row with `configured: false`

### Requirement: Status rows carry the auth label and the subscription flag

`GET /api/provider-auth/status` SHALL copy the catalogue entry's `authLabel` onto a configured, environment-sourced api-key row, and SHALL report `authenticated: true` for that row when it has `authLabel`, no stored key, no `envVar` and is not `ambient` (an environment credential pi resolves itself, like `ambient`). Because pi labels every environment credential, an env-var row keeps its existing `authenticated` value. Each OAuth registry entry and OAuth status row SHALL carry `subscription` (boolean), taken from the pi provider's OAuth `isSubscription` (absent → `false`). On pi 1.0.0 every registry provider except `openrouter` and `radius` reports `subscription: true`.

#### Scenario: Federation row
- **WHEN** the catalogue reports `anthropic` as `{ configured: true, source: "environment", authLabel: "workload identity federation" }` and nothing is stored
- **THEN** the `anthropic-api` row SHALL report `configured: true`, `authenticated: true`, `source: "environment"`, `authLabel: "workload identity federation"`
- **AND** the `anthropic` OAuth row SHALL report `configured: false`

#### Scenario: Env-var row is not promoted by its label
- **WHEN** the catalogue reports `anthropic` as `{ configured: true, source: "environment", envVar: "ANTHROPIC_API_KEY", authLabel: "ANTHROPIC_API_KEY" }`
- **THEN** the `anthropic-api` row SHALL report `authenticated: false`

#### Scenario: Subscription flag
- **WHEN** a client requests `GET /api/provider-auth/providers` against pi 1.0.0
- **THEN** `anthropic` SHALL report `subscription: true`, and `openrouter` and `radius` SHALL report `subscription: false`

### Requirement: Radius MCP server configuration

The server SHALL expose `GET /api/provider-auth/radius/mcp` and `POST /api/provider-auth/radius/mcp`, operating on the Pi-global `mcp.json` only and mirroring pi 1.0.0's `/login` follow-up. Both routes SHALL sit behind the server-wide gates that cover every `/api/*` route (universal network guard, route-tier gate, and — for `POST` — the mutation-origin gate). Each SHALL carry a route-tier entry (`operate`) and SHALL be accounted for in the MCP tool manifest on the same terms as every other `/api/*` route (the existing `/api/provider-auth/` denylist prefix covers them). The Radius MCP URL SHALL equal pi's `RADIUS_MCP_URL` (`https://radius.pi.dev/mcp` on pi 1.0.0). URL comparison SHALL ignore trailing slashes.

`GET` SHALL answer HTTP 503 (`runtime-unavailable`) when the pi runtime surface needed to locate the agent directory could not be loaded; otherwise `{ configured, path, name }`:
- `configured` is true when a global HTTP entry with the Radius MCP URL already carries `auth.provider: "radius"`.
- `name` is the entry name a configure would write: the URL-matched entry's name; else `radius`; else `radius-mcp` when another server already uses `radius`.
- `path` is the absolute global `mcp.json` path.

It SHALL answer `configured: false` with HTTP 200 when the file is absent, and HTTP 409 `provider_auth.radius_mcp_write_refused` (`reason: "unparseable"`) when the file cannot be parsed. The computed `name` reflects the global file only; a name the writer later refuses (e.g. a `-`/`_` collision with a trusted folder's entry) surfaces as a `POST` refusal.

Every refusal body SHALL carry `error` text plus a stable domain-prefixed `code` the client maps to an `err.*` translation key, following the provider-auth convention (`provider_auth.credential_type_conflict`): `provider_auth.radius_mcp_runtime_unavailable`, `provider_auth.radius_mcp_no_credential`, `provider_auth.radius_mcp_overridden`, or `provider_auth.radius_mcp_write_refused` with `vars.reason` set to the writer's refusal code (e.g. `unparseable`, `name-collision`). `POST` SHALL evaluate in this order and stop at the first match, leaving `mcp.json` untouched on any refusal:
1. runtime unavailable → HTTP 503 `provider_auth.radius_mcp_runtime_unavailable` (the override check cannot be trusted);
2. no `radius` OAuth credential in `auth.json` → HTTP 409 `provider_auth.radius_mcp_no_credential`;
3. `models.json` `radius` override present → HTTP 409 `provider_auth.radius_mcp_overridden`;
4. `mcp.json` unparseable → HTTP 409 `provider_auth.radius_mcp_write_refused` (`reason: "unparseable"`);
5. already configured (as `GET` defines it) → no-op `{ configured: true, written: false }`;
6. otherwise write. The write SHALL touch exactly one global entry through the `mcp-client` config writer's single-entry save operation (defined by `migrate-mcp-to-pi-builtin`; this requirement cannot be implemented before that change lands): either the URL-matched entry with `auth: { provider: "radius" }` set and its `oauth` key removed, or a new `{ url, auth: { provider: "radius" } }` entry under the computed name. Within that write, every other entry and key SHALL be preserved. A writer refusal SHALL map to HTTP 409 `provider_auth.radius_mcp_write_refused` with `vars.reason`, and nothing SHALL be written. After a successful write the server SHALL dispatch `/reload` to every reload fan-out target through `dispatchReload`, and answer `{ configured: true, written: true, name, reloaded, deferred }`, where `reloaded` counts only targets whose outcome was an actual reload (`respawn` or `forwarded`), `deferred` counts busy targets queued until idle (see `headless-reload`), and an undeliverable (`error`) target is counted in neither. Neither the request body, nor credentials, nor any header value SHALL be logged.

#### Scenario: Configure on a fresh install
- **WHEN** a `radius` OAuth credential is stored, `mcp.json` has no server with the Radius MCP URL and no server named `radius`, and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** `mcp.json` SHALL contain `mcpServers.radius = { url: "https://radius.pi.dev/mcp", auth: { provider: "radius" } }`
- **AND** the response SHALL carry `written: true` and every fan-out target SHALL have been dispatched `/reload` via `dispatchReload`

#### Scenario: Busy session is not counted as reloaded
- **WHEN** a write succeeds with three fan-out targets of which one is streaming and deferred by `dispatchReload`
- **THEN** the response SHALL carry `reloaded: 2` and `deferred: 1`
- **AND** the streaming session SHALL be reloaded once it is idle

#### Scenario: Existing URL entry is upgraded in place
- **WHEN** `mcp.json` holds `mcpServers.gw = { url: "https://radius.pi.dev/mcp/", oauth: { clientId: "x" }, exposure: "codemode" }`
- **THEN** after `POST` the entry `gw` SHALL be `{ url: "https://radius.pi.dev/mcp/", exposure: "codemode", auth: { provider: "radius" } }` with no `oauth` key and no new entry added

#### Scenario: Name taken by another server
- **WHEN** `mcp.json` holds an unrelated server named `radius` and no entry with the Radius MCP URL
- **THEN** `GET` SHALL report `name: "radius-mcp"` and `POST` SHALL write the new entry under `radius-mcp`, leaving the other `radius` entry untouched

#### Scenario: Already configured
- **WHEN** a global entry with the Radius MCP URL already has `auth.provider: "radius"`
- **THEN** `GET` SHALL report `configured: true` and `POST` SHALL answer `written: false`, write nothing, and dispatch no reload

#### Scenario: No Radius credential
- **WHEN** `auth.json` holds no `radius` OAuth credential and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** the server SHALL return 409 with `code: "provider_auth.radius_mcp_no_credential"` and SHALL NOT touch `mcp.json`

#### Scenario: Already configured but signed out
- **WHEN** a global entry with the Radius MCP URL already has `auth.provider: "radius"` and `auth.json` holds no `radius` OAuth credential
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_no_credential"` (refusals are evaluated before the no-op)

#### Scenario: Override present
- **WHEN** a `radius` OAuth credential is stored and `models.json` carries a `radius` override
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_overridden"` and SHALL NOT touch `mcp.json`

#### Scenario: Runtime unavailable
- **WHEN** the pi-coding-agent module could not be loaded (the OAuth registry reports an error) and a client posts `POST /api/provider-auth/radius/mcp`
- **THEN** `POST` and `GET` SHALL return 503 with `code: "provider_auth.radius_mcp_runtime_unavailable"`, and `mcp.json` SHALL NOT be touched

#### Scenario: Writer collision refusal is surfaced
- **WHEN** the computed name collides in `-`/`_` form with an entry of a known trusted folder's project layer
- **THEN** `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_write_refused"` and `vars.reason: "name-collision"`, write nothing, and dispatch no reload

#### Scenario: Unparseable mcp.json is refused
- **WHEN** the global `mcp.json` is not parseable
- **THEN** `GET` and `POST` SHALL return 409 with `code: "provider_auth.radius_mcp_write_refused"` and `vars.reason: "unparseable"`, the file bytes SHALL be unchanged, and no reload SHALL be dispatched

#### Scenario: Routes are tiered and manifest-accounted
- **WHEN** the MCP manifest completeness check and the route-tier table are evaluated
- **THEN** both routes SHALL have an `operate` route-tier entry and SHALL be accounted for by the MCP tool manifest (denylisted via the `/api/provider-auth/` prefix)

### Requirement: Legacy Azure provider id is reported

pi 1.0.3 renamed the provider `azure-openai-responses` to `azure`. Sessions that use the old id fall back to another model and lose their prompt cache. The server SHALL scan the files in pi's agent directory (honouring `PI_CODING_AGENT_DIR`). The scan itself SHALL be read-only and side-effect free: no lock, no quarantine copy, no write. Each file read SHALL be isolated, so one failing read cannot affect the others:
- `auth.json` top-level keys equal to the old id;
- `settings.json`: `defaultProvider` equal to the old id or starting with `<old id>/`, `enabledModels` entries equal to the old id or starting with `<old id>/`, and `modelThinkingLevels` keys equal to the old id or starting with `<old id>/`;
- `models.json` `providers` keys equal to the old id.

The server SHALL expose the result at `GET /api/provider-auth/legacy-provider-ids` as `{ legacyProviderIds }`, a list of `{ legacyId: "azure-openai-responses", newId: "azure", locations }`, where `locations` names each matched place. The list SHALL be empty when nothing matched. The `GET /api/provider-auth/status` body SHALL stay a bare array (clients pin that shape), so it does not carry the list. The scan SHALL NOT return, log or serialize any credential or setting value. A missing, unreadable or unparseable file SHALL be skipped without failing the response. The custom-endpoint API type `azure-openai-responses` SHALL NOT be reported, because it is still a valid pi-ai API.

#### Scenario: Old key in auth.json
- **WHEN** `auth.json` has a top-level key `azure-openai-responses`
- **THEN** `legacyProviderIds` SHALL contain one entry whose `locations` include `auth.json`
- **AND** the response SHALL contain no value from that key

#### Scenario: Old id in settings
- **WHEN** `settings.json` has `defaultProvider: "azure-openai-responses"` and an `enabledModels` entry `azure-openai-responses/gpt-5`
- **THEN** the entry's `locations` SHALL include `settings.json:defaultProvider` and `settings.json:enabledModels`

#### Scenario: Prefix needs a boundary
- **WHEN** `enabledModels` contains `azure-openai-responses2/gpt-5` only
- **THEN** `legacyProviderIds` SHALL be empty

#### Scenario: Nothing to report
- **WHEN** no scanned file contains the old id
- **THEN** `legacyProviderIds` SHALL be an empty list

#### Scenario: API type is not a provider id
- **WHEN** `models.json` defines a custom provider `my-azure` with `api: "azure-openai-responses"`
- **THEN** `legacyProviderIds` SHALL be empty

#### Scenario: Old provider key in models.json
- **WHEN** `models.json` has a `providers` key `azure-openai-responses`
- **THEN** the entry's `locations` SHALL include `models.json:providers`

#### Scenario: The scan writes nothing on a corrupt file
- **WHEN** `auth.json` contains unparseable bytes and `scanLegacyProviderIds()` runs
- **THEN** the scan SHALL return without throwing, report nothing for `auth.json`, leave `auth.json` byte-identical, and create no file (the status route's existing quarantine behaviour is unchanged)

### Requirement: Credential writes settle before server exit

The server SHALL NOT complete an exit while a credential write through its `ModelRuntime` is in flight, for any exit it controls. A credential write is any modification the runtime has started and not yet written or failed, for example a rotated OAuth single-use refresh token. The exits it controls are: the idle auto-stop, `POST /api/shutdown`, `POST /api/restart` (both the Electron-respawn branch and the spawned-orchestrator branch), and SIGTERM / SIGINT.

Before waiting, the server SHALL close an auth gate. Once the gate is closed, no new runtime auth work SHALL start: a `getAuth` or `streamSimple` call made through the server SHALL reject with `ServerStoppingError` (code `SERVER_STOPPING`) without reaching the runtime, except that a caller joining a resolution already in flight MAY receive its result (no new runtime work starts). The wait SHALL cover the dashboard's own `getAuth` calls already in flight and every modification the runtime reports pending, and SHALL repeat until a full pass finds neither, so a write that begins after a snapshot is still waited for.

The wait SHALL be bounded by a budget (`CREDENTIAL_SETTLE_BUDGET_MS`, 2000 ms) that is smaller than every caller's kill budget (restart orchestrator SIGKILL 3 s, Electron shutdown poll 5 s, CLI 5 s). When the budget elapses the server SHALL exit anyway and write one log line carrying the count of unsettled operations and no credential, provider id or token.

Concurrent exit paths (for example a restart route and the SIGTERM the restart orchestrator sends) SHALL share one settle; neither SHALL shorten the other's wait or exit before it completes. A server that has not created its `ModelRuntime` SHALL NOT create one to settle. Gate closure SHALL happen only at the point of no return of an exit path: a request that is refused or fails before it commits to exiting (for example a restart refused for an ephemeral server) SHALL leave the gate open. No wire protocol or HTTP response shape changes.

#### Scenario: A refresh in flight at SIGTERM is written before exit
- **WHEN** an OAuth refresh holds a pending runtime modification and the server receives SIGTERM
- **THEN** the process does not exit until that modification has been written or has failed
- **AND** the exit intent is still recorded as `signal` and the metadata flush still runs

#### Scenario: Auth work started after the gate closes is refused
- **WHEN** the gate is closed and `InternalAuthStorage.getApiKeyAndHeaders` or `getStreamSimpleFn` is called
- **THEN** it rejects with `ServerStoppingError` and the runtime is not called

#### Scenario: A write that begins during the wait is still waited for
- **WHEN** an in-flight `getAuth` starts a runtime modification after the first settle pass began
- **THEN** the exit still waits for that modification

#### Scenario: A stuck write cannot hold the exit past the budget
- **WHEN** a runtime modification never resolves
- **THEN** the process exits once `CREDENTIAL_SETTLE_BUDGET_MS` has elapsed
- **AND** exactly one log line states the number of unsettled operations and carries no credential data

#### Scenario: A refused or failed exit request leaves the gate open
- **WHEN** `POST /api/restart` is refused for an ephemeral server, cannot resolve the CLI path or loader, or the orchestrator spawn throws
- **THEN** the auth gate stays open and subsequent auth work runs normally

#### Scenario: Restart and its SIGTERM share one settle
- **WHEN** `POST /api/restart` is accepted and the orchestrator then sends SIGTERM during the wait
- **THEN** one settle runs and the process exits once, after it completes

#### Scenario: A restart keeps its exit code when SIGTERM arrives during the wait
- **WHEN** `POST /api/restart` is accepted on an Electron-owned server and SIGTERM arrives before the exit timer fires
- **THEN** the process exits with `ELECTRON_RESTART_EXIT_CODE`, not 0

### Requirement: Stored settings in the provider status
`GET /api/provider-auth/status` SHALL treat every stored api-key credential as stored, whether it holds a key, an `env`, both or neither. Such a row SHALL be listed as configured with source `stored` and SHALL be removable. `maskedKey` SHALL be present only when a key is stored. The row SHALL carry `env` as a list of `{ name, value?, secret? }` masked as specified by the `provider-env-config` capability, `piReady` as specified there, and, for a catalogued provider, the detected `method`, the `missing` required names (only when `piReady` is false) and any `warnings`. A stored api-key credential whose provider has no catalogue row and is not a custom endpoint SHALL still be listed, so it can be removed.

#### Scenario: Key-less entry is listed
- **WHEN** `auth.json` holds `{ "google-vertex": { "type": "api_key", "env": { "GOOGLE_CLOUD_PROJECT": "rackinspect-prod", "GOOGLE_CLOUD_LOCATION": "eu" } } }`
- **THEN** the `google-vertex` row SHALL have `configured: true` and `source: "stored"` and no `maskedKey`
- **AND** its `env` SHALL list both names with their values

#### Scenario: Stored entry for a provider outside the catalogue
- **WHEN** `auth.json` holds `{ "acme-llm": { "type": "api_key", "key": "sk-1" } }`, `acme-llm` is not in the provider catalogue and is not a custom endpoint
- **THEN** a row for `acme-llm` SHALL be listed and removable

#### Scenario: Bare credential-chain entry is listed and removable
- **WHEN** `auth.json` holds `{ "amazon-bedrock": { "type": "api_key" } }`, as the Host login method and pi's credential-chain login write it
- **THEN** the row SHALL be listed with `source: "stored"`
- **AND** `DELETE /api/provider-auth/amazon-bedrock` SHALL remove it

### Requirement: Host detection for provider setup
The server SHALL expose `GET /api/provider-auth/detect?provider=<id>` behind the same network guard and route tier as the credential write. It SHALL report what the dashboard host already has for that provider and the method to preselect, read from the host account the server runs as and from the same locations pi checks: for `google-vertex`, whether the Application Default Credentials file pi reads exists (`GOOGLE_APPLICATION_CREDENTIALS` from the process environment, else `~/.config/gcloud/application_default_credentials.json`) and, when it does, its project (`quota_project_id`, else the active gcloud configuration's `core/project`) and its account when the file names one (`client_email`); for `amazon-bedrock`, the profile names in the AWS config file (`[profile <name>]` reported as `<name>`, `[default]` as `default`) with each profile's region, plus profile names found only in the credentials file (no region), and whether credentials are present in the process environment or a container/IRSA role. The response SHALL contain names, regions, project IDs and account emails only, never a key, token, secret or file contents. A provider with nothing to detect SHALL answer with no findings, not an error. Unreadable or malformed host files SHALL count as not found.

#### Scenario: gcloud login detected
- **WHEN** the host has an Application Default Credentials login whose project is `rackinspect-prod`
- **THEN** `GET /api/provider-auth/detect?provider=google-vertex` SHALL report that login with project `rackinspect-prod` and suggest the gcloud-login method

#### Scenario: AWS profiles detected
- **WHEN** the host's AWS config defines `[profile rackinspect]` with `region = eu-central-1` and `[default]`
- **THEN** the response for `amazon-bedrock` SHALL list both profiles with their regions
- **AND** it SHALL NOT contain any value from the AWS credentials file

#### Scenario: No AWS profiles
- **WHEN** the host has no AWS profiles and no AWS credentials
- **THEN** the response for `amazon-bedrock` SHALL list no profiles and suggest the API-key method

#### Scenario: Nothing on the host
- **WHEN** the host has no gcloud login
- **THEN** the response for `google-vertex` SHALL report no login and suggest the key-file method

#### Scenario: Detection refused off-tier
- **WHEN** a client without the credential-write tier calls the detect endpoint
- **THEN** the server SHALL refuse it as it refuses the credential write

### Requirement: Service-account key file inspection
The server SHALL expose `GET /api/provider-auth/key-file?path=<path>` behind the same guard and tier as the credential write. It SHALL be listed in the route-tier map at the credential-write tier. It SHALL read the file only when its real path (symbolic links resolved) is a regular file of at most 64 KiB that the browse confinement allows for the request, and SHALL answer `{ ok: true, project, account }` from the file's `project_id` and `client_email` when it is a service-account key (`type: "service_account"`). Otherwise it SHALL answer `{ ok: false, error }` with one of the codes `provider_auth.key_file_not_found`, `provider_auth.key_file_too_large`, `provider_auth.key_file_not_service_account`, `provider_auth.key_file_outside_roots` or `provider_auth.key_file_unreadable` (a directory, a special file, or a permission error). It SHALL never return any other field of the file.

#### Scenario: Valid key file
- **WHEN** `/run/secrets/vertex-sa.json` is a service-account key for project `rackinspect-prod`
- **THEN** the response SHALL be `{ ok: true, project: "rackinspect-prod", account: <client_email> }` and SHALL NOT contain `private_key`

#### Scenario: Not a key file
- **WHEN** the path names a file that is not JSON or has no `type: "service_account"`
- **THEN** the response SHALL be `{ ok: false, error: "provider_auth.key_file_not_service_account" }`

#### Scenario: Remote request outside the shared roots
- **WHEN** a request that is not locally trusted names a path outside its browse roots
- **THEN** the response SHALL be `{ ok: false, error: "provider_auth.key_file_outside_roots" }` and the file SHALL NOT be read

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

### Requirement: Package-loaded providers stay out of the sign-in registry
The OAuth provider registry SHALL NOT contain providers registered by the global package load, whenever that load runs relative to the registry being built.

#### Scenario: Package provider with OAuth registered after startup
- **GIVEN** the global package load registers `acme-llm` with an OAuth handler after the OAuth registry was built
- **WHEN** a client reads the OAuth provider list
- **THEN** `acme-llm` SHALL NOT be in it

### Requirement: Package provider sign-in start
The server SHALL expose `POST /api/package-providers/:id/sign-in` with body `{ method: "oauth" | "api_key" }`. For a package provider the global load applied, and a method the runtime composed for it with a login, the server SHALL run that login (the function pi's `/login` runs) with pi's device id on the shared flow lifecycle. Any other id or method SHALL get HTTP 400; a method whose credential type differs from a stored one SHALL get HTTP 409; neither starts a flow.

#### Scenario: Start a package OAuth sign-in
- **GIVEN** global package provider `acme-llm` offers an OAuth method that first asks to choose a method
- **WHEN** a client posts `{ method: "oauth" }` to `/api/package-providers/acme-llm/sign-in`
- **THEN** the server SHALL return HTTP 200 with `flowId` and `pending: { kind: "select", options }`

#### Scenario: Start the generic API key method
- **GIVEN** `acme-llm` was registered with key `$ACME_API_KEY`
- **WHEN** a client posts `{ method: "api_key" }`
- **THEN** the server SHALL return HTTP 200 with `pending: { kind: "secret", message: "Enter API key" }`

#### Scenario: Unknown provider or method
- **WHEN** a client posts to an id that is not an applied global package provider (including a built-in id such as `anthropic`, a package registration refused as `name_taken` or `command_value`, a session-reported provider, and an id whose credential key resolves to a different stored id), or a method other than `oauth` / `api_key`, or a method the provider has no login for
- **THEN** the server SHALL return HTTP 400 and start no flow

#### Scenario: Other credential type stored
- **GIVEN** `auth.json` holds an API key for `acme-llm`
- **WHEN** a client posts `{ method: "oauth" }` for `acme-llm`
- **THEN** the server SHALL return HTTP 409 naming the stored type, start no flow, and leave `auth.json` unchanged

### Requirement: Package sign-in start answers within 15 s
A package sign-in start SHALL answer at the flow's first user-facing step, or after 15 s with the flow still running and no `pending`, instead of failing.

#### Scenario: Slow first step keeps the flow
- **GIVEN** a package login that takes 20 s before its first prompt
- **WHEN** a client starts it
- **THEN** the server SHALL return HTTP 200 with `flowId` and `status: "pending"` after 15 s, and a later status read SHALL report the prompt

### Requirement: Package sign-in stores credentials like /login
A completed package sign-in SHALL store the credential the login returned under the provider's id, through the dashboard's locked, backed-up `auth.json` writer that built-in sign-in uses, keeping a stored `env` of an API-key entry. Bridges SHALL then be notified and the provider's models and availability refreshed. A cancelled, aborted, timed-out or failed sign-in, one returning an empty API key from an API-key method pi built from the registration (`form: key`), or one whose provider is no longer applied by the same package, SHALL store nothing and report an error. An API-key method the provider wrote (`form: prompts`) MAY return a credential holding variables without a key.

#### Scenario: Completion stores the credential
- **GIVEN** a package sign-in for `acme-llm` that asks two text questions and one select
- **WHEN** a client answers all three through the flow input route
- **THEN** `auth.json` SHALL hold the credential the package's login returned under `acme-llm`
- **AND** bridges SHALL receive a credentials-updated notification

#### Scenario: Abort mid-flow stores nothing
- **GIVEN** a package sign-in waiting on its second prompt
- **WHEN** the flow is cancelled or the server aborts it
- **THEN** `auth.json` SHALL NOT change

#### Scenario: Provider removed during sign-in
- **GIVEN** a package sign-in for `acme-llm` is pending
- **WHEN** its package is removed (or another package takes the id) and the login then completes
- **THEN** `auth.json` SHALL NOT change and the flow SHALL report `status: "error"`

#### Scenario: Empty key refused
- **GIVEN** a package API-key sign-in whose login pi built from the registration (`form: key`)
- **WHEN** the user submits an empty key and the login returns it
- **THEN** `auth.json` SHALL NOT change and the flow SHALL report an error

#### Scenario: Native API-key login returns variables only
- **GIVEN** a native package provider whose API-key login (`form: prompts`) returns `{ type: "api_key", env: { REGION: "eu" } }`
- **WHEN** the sign-in completes
- **THEN** `auth.json` SHALL hold that credential under the provider's id

### Requirement: Cancel ends a package sign-in at once
Cancel SHALL end a package flow immediately, even if the package's login ignores the abort signal, and a later result SHALL be discarded.

#### Scenario: Cancel ends a login that ignores the signal
- **GIVEN** a package login that polls without honouring its abort signal
- **WHEN** the client cancels the flow
- **THEN** the flow SHALL report `status: "error", error: "Cancelled"` at once, and a later resolve SHALL store nothing

### Requirement: Sign-in answers stay out of logs
Answers submitted to any sign-in flow (built-in or package, of any prompt type) SHALL NOT appear in the dashboard's own server logs, session history or event replay. A package sign-in's start and credential write SHALL each leave an audit line with the event name, the actor and the socket-peer IP, plus provider id, method and outcome, and never an answer. Output a package's own code writes is outside this guarantee.

#### Scenario: Secret answer withheld
- **GIVEN** a package sign-in whose login throws an error that echoes the key `sk-test-123` submitted to its `secret` prompt
- **WHEN** the flow reports its error
- **THEN** the flow error and the dashboard's log lines for the flow SHALL NOT contain `sk-test-123`

#### Scenario: Audit line on start
- **WHEN** a client starts a package sign-in for `acme-llm`
- **THEN** an audit line SHALL record the start with the actor, the socket-peer IP, `acme-llm` and the method

### Requirement: Package sign-in opens only web links
For a package sign-in, the server SHALL open an authorization URL in a browser and report it as `authUrl` only when it is an `http:` or `https:` URL. Any other URL SHALL fail the flow with an error naming the rejected scheme.

#### Scenario: Non-web URL rejected
- **WHEN** a package login publishes the authorization URL `file:///etc/passwd`
- **THEN** no browser SHALL open, no `authUrl` SHALL be reported, and the flow SHALL report `status: "error"`

### Requirement: Package provider registration JSON
The server SHALL expose `GET /api/package-providers/:id/registration` returning, for a provider the global load applied, a read-only description of what its package registered. Only known fields SHALL be included: name, base URL, API, the key, `authHeader`, headers, the OAuth / auth methods (name, kind, whether each has a login), the function fields pi defines (`streamSimple`, `refreshModels`, `images`, `classifiers`, the OAuth `login`, `refreshToken`, `getApiKey`, `modifyModels`), and per model its id, name, type, API, input/output kinds, numeric limits, reasoning flag and headers. A key or header value SHALL be shown only when it is a single `$NAME` / `${NAME}` reference; every other value, including a template mixing a literal with a reference and a `!command`, SHALL be replaced by the dashboard's mask marker. A base URL SHALL be shown without credentials or query. Function fields SHALL be shown as the marker `"ƒ"`. Any other id SHALL get HTTP 404. The route SHALL be on the same tier as `GET /api/package-providers` and on the MCP denylist.

#### Scenario: Registration with references and literals
- **GIVEN** `acme-llm` registered key `$ACME_API_KEY`, headers `X-Acme-Team: $ACME_TEAM` and `X-Client: pi`, an OAuth login and a `refreshModels`
- **WHEN** a client reads `/api/package-providers/acme-llm/registration`
- **THEN** the body SHALL hold `"apiKey": "$ACME_API_KEY"`, `"X-Acme-Team": "$ACME_TEAM"`, a masked `X-Client`, and `"ƒ"` for the login and `refreshModels`

#### Scenario: Literal and mixed values are masked
- **GIVEN** a package registered `beta-llm` with key `sk-live-123`, header `Authorization: Bearer sk-x-$TEAM` and base URL `https://user:pw@api.beta.example/v1?key=abc`
- **WHEN** a client reads its registration
- **THEN** the body SHALL contain none of `sk-live-123`, `sk-x-`, `pw` or `abc`, SHALL hold the mask for the key and the header, and the base URL `https://api.beta.example/v1`

#### Scenario: Unknown fields are left out
- **GIVEN** a package registration carries a field the dashboard does not know, holding a string
- **WHEN** a client reads its registration
- **THEN** the field SHALL NOT be in the body

#### Scenario: Unknown or session provider
- **WHEN** a client reads the registration of an id that is not an applied global package provider (a built-in, a session-reported provider, a `name_taken` registration)
- **THEN** the server SHALL answer HTTP 404

### Requirement: Package provider credential write
The server SHALL expose `GET`, `PUT` and `DELETE /api/package-providers/:id/credential` for a provider the global load applied, gated like the package sign-in (the id applied by its package, stored under its own id, not a built-in or `name_taken` id), with the gate checked again after the last await before writing; any other id SHALL get HTTP 400 and nothing SHALL be written. `DELETE` SHALL remove the stored credential. `GET` SHALL return the stored credential's type, whether a key is stored (as the mask marker, never the key), and its variable names with every value masked; an OAuth credential SHALL return no token. `PUT` with `{ key?, env?: { set?, remove? } }` SHALL write through the locked, backed-up `auth.json` writer:
- for an API-key method pi builds from the registration (`form: key`), a result holding variables without a key SHALL be refused with `provider_auth.package_key_required`; this takes precedence over the OAuth rule below when the provider has both methods and nothing is stored;
- a variable named like the key's own variable SHALL be refused, because pi reads the key only from the stored key;
- a key or variable value equal to the mask marker SHALL keep the stored value;
- variables MAY be added to a stored OAuth credential's `env`; with no stored credential an OAuth provider's variables SHALL be refused with `provider_auth.package_no_credential`;
- a `key` (a value or `null`) sent for a stored OAuth credential SHALL be refused with HTTP 409 and the existing credential-type-conflict code, naming the remove-first path;
- `env.remove` SHALL delete the named variables; `key: null` SHALL remove the key, subject to the first rule;
- variable names and values SHALL pass the same validation and limits as built-in provider variables; a reserved name SHALL be refused.

After a successful write or removal the server SHALL refresh the provider's availability without network access, within a bounded wait, before answering; notify bridges; and write an audit line naming the event, the provider and the request's actor fields, never a value. A failed write or removal SHALL answer with the same refusal body as "Credential removal reports a refusal to the client" (a code and a message), never a generic server error. The three verbs SHALL be on the tier of `PUT /api/provider-auth/api-key` and on the MCP denylist.

#### Scenario: Key and variables stored together
- **WHEN** a client puts key `k1` with `env.set = { ACME_TEAM: "a" }` for package provider `acme-llm`
- **THEN** `auth.json` SHALL hold `{ "type": "api_key", "key": "k1", "env": { "ACME_TEAM": "a" } }` under `acme-llm`
- **AND** the next package provider list SHALL report `acme-llm` set up

#### Scenario: Variables without a key are refused
- **GIVEN** `auth.json` has no `acme-llm` entry and `acme-llm`'s API-key method has `form: key`
- **WHEN** a client puts `env.set = { ACME_TEAM: "a" }` without a key
- **THEN** the server SHALL answer with `provider_auth.package_key_required` and `auth.json` SHALL NOT change

#### Scenario: Removing the key with variables kept is refused
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM` for `acme-llm`
- **WHEN** a client puts `key: null` keeping the variables
- **THEN** the server SHALL answer with `provider_auth.package_key_required` and `auth.json` SHALL NOT change

#### Scenario: Masked values are kept
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM = "a"` for `acme-llm`
- **WHEN** a client puts the mask marker as the key and `env.set = { ACME_TEAM: <mask>, ACME_TIER: "pro" }`
- **THEN** `auth.json` SHALL hold key `k1`, `ACME_TEAM = "a"` and `ACME_TIER = "pro"`

#### Scenario: Read never returns secrets
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM = "a"` for `acme-llm`
- **WHEN** a client reads `/api/package-providers/acme-llm/credential`
- **THEN** the body SHALL contain neither `k1` nor `a`, and SHALL name `ACME_TEAM`

#### Scenario: Variables on an OAuth credential
- **GIVEN** `auth.json` holds an OAuth credential for `oauth-llm`, whose headers reference `$OAUTH_TEAM`
- **WHEN** a client puts `env.set = { OAUTH_TEAM: "t" }`
- **THEN** the OAuth credential SHALL keep its tokens and gain `env.OAUTH_TEAM = "t"`

#### Scenario: Native provider resolves its own credential
- **GIVEN** a native package provider whose API-key method asks its own questions (`form: prompts`)
- **WHEN** a client puts `env.set = { REGION: "eu" }` without a key
- **THEN** the write SHALL NOT be refused for the missing key

#### Scenario: Key over an OAuth credential is refused
- **GIVEN** `auth.json` holds an OAuth credential for `acme-llm`
- **WHEN** a client puts key `k1` for `acme-llm`
- **THEN** the server SHALL answer HTTP 409 naming the stored type and `auth.json` SHALL NOT change

#### Scenario: Removing a package credential
- **GIVEN** `auth.json` holds key `k1` for `acme-llm`
- **WHEN** a client deletes `/api/package-providers/acme-llm/credential`
- **THEN** `auth.json` SHALL hold no `acme-llm` entry and the next list SHALL report `acme-llm` not set up

#### Scenario: Package replaced during the write
- **GIVEN** a credential write for `acme-llm` is in progress
- **WHEN** another package takes the id before the write completes
- **THEN** `auth.json` SHALL NOT change and the server SHALL answer with an error

#### Scenario: Key variable refused as a variable
- **GIVEN** `acme-llm`'s key is `$ACME_API_KEY`
- **WHEN** a client puts `env.set = { ACME_API_KEY: "k" }`
- **THEN** the server SHALL refuse the write naming `ACME_API_KEY` and `auth.json` SHALL NOT change

#### Scenario: Backend down does not delay the answer
- **GIVEN** `acme-llm`'s base URL does not answer
- **WHEN** a client puts key `k1`
- **THEN** the server SHALL answer within the bounded wait with the credential stored

#### Scenario: Not an applied package provider
- **WHEN** a client puts a credential for `anthropic`, a session-reported provider, or a `name_taken` registration
- **THEN** the server SHALL answer HTTP 400 and `auth.json` SHALL NOT change

#### Scenario: Reserved variable name refused
- **WHEN** a client puts `env.set = { PI_CODING_AGENT_DIR: "/x" }` for `acme-llm`
- **THEN** the server SHALL refuse the write naming the variable and `auth.json` SHALL NOT change

### Requirement: Optional prompts are reported
When a login's text prompt is marked optional (`allowEmpty`), the flow status SHALL report the pending prompt as optional. The flow input route keeps accepting any string, an empty one included (unchanged); whether an empty answer may be sent is the client's decision from this flag. The flow status SHALL carry `messageKind` (`progress` or `info`) with its `message`, and a message SHALL be cleared when the login asks its next prompt, except that an `info` message SHALL stay while that prompt is a pending `manual_code` prompt and SHALL be cleared when that prompt settles or the flow ends, unless a newer message replaced it. A client SHALL treat a message without `messageKind` as progress.

#### Scenario: Optional prompt answered empty
- **GIVEN** a package login asks `{ message: "Organisation", allowEmpty: true }`
- **WHEN** a client reads the flow status and posts an empty answer
- **THEN** the status SHALL mark the prompt optional and the login SHALL receive an empty string

#### Scenario: Progress message is marked and cleared
- **GIVEN** a login reports progress "Checking…" and then asks a prompt
- **WHEN** a client reads the flow status after each step
- **THEN** the first status SHALL carry message "Checking…" marked as progress, and the second SHALL carry no message

#### Scenario: Prompt without allowEmpty is not optional
- **GIVEN** a login asks `{ message: "Server address" }`
- **WHEN** a client reads the flow status
- **THEN** the pending prompt SHALL NOT be marked optional

#### Scenario: Info message stays beside a manual-code prompt
- **GIVEN** a login reports an `info` message and then asks a `manual_code` prompt
- **WHEN** a client reads the flow status
- **THEN** the status SHALL carry the info message and the pending prompt

#### Scenario: Info message ends with its manual-code prompt
- **GIVEN** a login's `info` message is shown beside a pending `manual_code` prompt
- **WHEN** the prompt is answered or aborted and the login reports nothing new
- **THEN** the next flow status SHALL carry no message and no pending prompt

#### Scenario: Info message is cleared by any other prompt
- **GIVEN** a login reports an `info` message and then asks a `text`, `secret` or `select` prompt
- **WHEN** a client reads the flow status
- **THEN** the status SHALL carry no message
