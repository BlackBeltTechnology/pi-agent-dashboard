# provider-copies Specification

## Purpose
TBD - created by archiving change add-provider-advanced-settings. Update Purpose after archive.

## Requirements

### Requirement: Add another provider
For a connected built-in provider whose sign-in is an API key and nothing else (a stored key, a key from an
environment variable, or a key command, with no other credential variable such as a resource name, project or
profile), the provider dialog's Advanced section SHALL offer the row **Add another <provider name>** below its
other rows (Endpoint, Models, Variables when the method takes variables, Edit as JSON; see `provider-overrides`). It SHALL open the same dialog in copy mode
with a required **Name** field and an API key field whose empty value means "use <provider name>'s key". The
primary action SHALL read **Add provider** and stay disabled until Name is valid. Copies of OAuth or multi-field
sign-ins SHALL NOT be offered.

#### Scenario: Copy offered for a key-only provider
- **WHEN** the user opens Advanced on Google Vertex AI signed in with an API key
- **THEN** the row **Add another Google Vertex AI** SHALL be shown after Endpoint, Models and Edit as JSON

#### Scenario: Copy offered for a key command
- **WHEN** the user opens Advanced on OpenAI whose key comes from a key command
- **THEN** the row **Add another OpenAI** SHALL be shown

#### Scenario: No copy for a subscription
- **WHEN** the user opens Advanced on Anthropic (Claude Pro/Max)
- **THEN** no **Add another** row SHALL be shown

#### Scenario: No copy when the sign-in needs more than a key
- **WHEN** the user opens Advanced on Azure OpenAI (key plus resource name) or Amazon Bedrock (AWS profile)
- **THEN** no **Add another** row SHALL be shown

#### Scenario: Copy row follows Variables
- **WHEN** the user opens Advanced on OpenAI (API Key) with a stored key
- **THEN** the row **Add another OpenAI (API Key)** SHALL be shown after Endpoint, Models, Variables and Edit as JSON

### Requirement: A copy's id
A copy SHALL be stored in `<agentDir>/providers.json#providers` (`agentDir` honours `PI_CODING_AGENT_DIR`) under `<base id>-<name>`, where the name is
lower-cased and every run of characters outside `[a-z0-9]` becomes one `-`, trimmed of leading and trailing `-`.
An empty result SHALL be refused (400 `providers.name_invalid`). On create only, an id any registry provider
already uses SHALL be refused (409 `providers.id_taken`, see `custom-provider-crud`). `copyOf` SHALL be
immutable. If pi later ships a built-in with the same id, the copy SHALL NOT be registered and its row SHALL warn
"Name now used by pi: rename this copy".

#### Scenario: Name to id
- **WHEN** the user names a copy of `google-vertex` `EU West 4`
- **THEN** its id SHALL be `google-vertex-eu-west-4`

#### Scenario: Name with no usable characters
- **WHEN** the user names a copy `***`
- **THEN** the write SHALL be refused with `providers.name_invalid`

### Requirement: A copy is registered from its base
A copy's entry SHALL hold `copyOf: <base id>`, an optional `apiKey` and a `block` (pi provider-config fields:
`baseUrl`, `headers`, `authHeader`, `compat`, `modelOverrides`, `models`, ...). In every pi session and in the
server's registry a copy SHALL be registered as a non-built-in provider with the base's API type and:
- **Models**: the base's effective models (after the base's own `models.json` block is applied), each with
  `baseUrl` and `headers` stripped, so the copy's configuration applies; the copy block's `compat` and
  `modelOverrides` merged into each model; the copy block's `models[]` entries added or replacing by id.
- **Config**: the base's `models.json` block provider fields (`baseUrl`, `headers`, `authHeader`) overlaid by the
  copy's `block`, so the copy's `baseUrl` wins.
- **Name**: set at registration, so the session's display name is the copy's.

The same input SHALL give the same copy in sessions and on the server. A copy SHALL be re-registered when its
block, the base key, the base `models.json` block or the base's models change: the bridge snapshot compares a
block hash, `copyOf` and a base fingerprint (resolved key hash, base block hash, base model ids), and every copy is
re-registered on `credentials_updated` and model-registry refresh, without a write. Copies SHALL NOT appear in the
Add-provider picker.

#### Scenario: Vertex global copy
- **WHEN** the user adds a copy of Google Vertex AI named `global` with Region `global`
- **THEN** `providers.json` SHALL hold `google-vertex-global` with `copyOf: "google-vertex"` and the regional `block.baseUrl`
- **AND** the model picker SHALL offer `google-vertex-global/gemini-3.1-pro-preview`

#### Scenario: Copy baseUrl differs from the base and is used
- **WHEN** `models.json` sets `providers.google-vertex.baseUrl` to the `us-central1` URL and the copy's `block.baseUrl` is the `global` URL
- **THEN** requests to `google-vertex-global/m` SHALL go to the `global` URL and requests to `google-vertex/m` to the `us-central1` URL

#### Scenario: Copy behaves like its base
- **WHEN** the same prompt is sent to `google-vertex/m` and to `google-vertex-global/m`
- **THEN** both requests SHALL carry the same request body shape and headers apart from the endpoint

#### Scenario: Base auth fields reach the copy
- **WHEN** `models.json` sets `providers.openai.headers = { "X-Org": "a" }` and the copy `openai-team` sets `block.headers = { "X-Team": "t" }`
- **THEN** requests to `openai-team` SHALL carry both `X-Org: a` and `X-Team: t`

#### Scenario: Base override reaches the copy
- **WHEN** `models.json` sets `providers.google-vertex.modelOverrides.m.maxTokens = 32768`
- **THEN** the copy's model `m` SHALL report `maxTokens` 32768 in sessions and in `GET /api/models`

#### Scenario: Base block change re-registers the copy
- **WHEN** the base's `models.json` block changes and `credentials_updated` is broadcast
- **THEN** each session SHALL re-register the copy with the new base configuration

### Requirement: A copy has no discovery
Discovery, the provider catalogue cache and the provider probe SHALL skip entries with `copyOf`.
`POST /api/providers/:name/refresh` on a copy SHALL answer 400 `providers.copy_has_no_discovery` and broadcast
nothing.

#### Scenario: Refresh on a copy
- **WHEN** a client sends `POST /api/providers/google-vertex-global/refresh`
- **THEN** the response SHALL be 400 `providers.copy_has_no_discovery`

#### Scenario: No models request for a copy
- **WHEN** the server or a session registers `google-vertex-global`
- **THEN** no `/v1/models` request SHALL be made for it

### Requirement: Copy rows
A copy SHALL be listed in the connected list as its own row named `<base name> · <name>` with `custom: true` and
the `providers.json` entry as its source, offering Edit (the provider dialog in copy mode, Name read-only) and
Remove (`DELETE /api/providers/:name`). For a copy of Google Vertex AI the copy dialog's Project and Region SHALL
write `block.baseUrl` through one `PATCH /api/providers/:name` (see `provider-env-config`).

#### Scenario: Copy row
- **WHEN** `google-vertex-global` exists
- **THEN** the connected list SHALL show `Google Vertex AI · global` with Edit and Remove

#### Scenario: Vertex copy region is one write
- **WHEN** the user sets Region `europe-west4` on the copy `google-vertex-eu` and saves
- **THEN** one `PATCH /api/providers/google-vertex-eu` SHALL write `block.baseUrl` and `models.json` SHALL be untouched

### Requirement: Shared or own key
A copy without `apiKey` SHALL authenticate with the base provider's credential as the surface resolves it: a pi
session through `ModelRegistry.getApiKeyForProvider(<base>)`, the server through `auth.json[<base>]` and its own
environment, re-resolved on every registry refresh. A copy with `apiKey` SHALL use it (a literal or `$ENV_VAR`; a
literal SHALL never be returned to the browser). A surface that cannot resolve a shared key SHALL leave the copy's
models out of its model list; the row SHALL warn "Needs a key: <base name> is not signed in" when the server
cannot resolve it. When the shared key is a command, the server SHALL exclude the copy's models from server calls
with reason `command_value` and the row SHALL warn "Server can't use <base name>'s key command"; sessions still
run the command.

#### Scenario: Shared key
- **WHEN** a copy has no `apiKey` and Google Vertex AI holds a key
- **THEN** requests to the copy SHALL use Google Vertex AI's key

#### Scenario: Base key changes
- **WHEN** the user replaces Google Vertex AI's key
- **THEN** the next request to a shared-key copy SHALL use the new key without editing the copy

#### Scenario: Base removed
- **WHEN** the user removes Google Vertex AI's key while a shared-key copy exists
- **THEN** the copy row SHALL show the needs-a-key warning and its models SHALL leave the picker

#### Scenario: Shared key is a command
- **WHEN** OpenAI's key comes from `!op read op://ai/openai` and the copy `openai-team` has no `apiKey`
- **THEN** the server SHALL exclude `openai-team` models with reason `command_value`
- **AND** the row SHALL warn "Server can't use OpenAI's key command"
