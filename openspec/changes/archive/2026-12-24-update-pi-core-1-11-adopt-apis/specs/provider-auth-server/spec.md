## MODIFIED Requirements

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
