## MODIFIED Requirements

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

## ADDED Requirements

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
When `PUT /api/provider-auth/api-key` stores a key for `google-vertex`, the server SHALL answer without waiting, then send one token-count request for the model the catalogue names for the check to `https://aiplatform.googleapis.com` with the key, without following redirects and with a 10-second timeout. The status row SHALL carry `keyCheck: { state: "pending" | "ok" | "failed", status?, message? }`. Only a 401 or 403 answer, a timeout or a network error SHALL count as failed; any other answer (including 404 for a model the project cannot use) SHALL count as ok, because Google accepted the key. The write SHALL NOT be undone when the check fails. The result SHALL be kept in memory only (lost on restart), SHALL be dropped when the key changes or the credential is removed, and a result from an older save SHALL NOT overwrite a newer one. The key SHALL NOT appear in logs or in the result.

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
- **WHEN** the check's token-count request answers 404 because the project cannot use that model
- **THEN** the row SHALL carry `keyCheck: { state: "ok" }`
