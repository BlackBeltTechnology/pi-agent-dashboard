# custom-provider-crud Specification

## Purpose
Defines single-provider write semantics for `~/.pi/agent/providers.json`, so one custom OpenAI-compatible endpoint can be created, edited, or deleted without the caller resending — and risking the loss of — every other entry in the file.

## Requirements

### Requirement: Single-provider update endpoint

The server SHALL expose `PATCH /api/providers/:name` accepting a partial provider body (`baseUrl`, `api`, `apiKey`, `block`, optional `revision`, and on create `copyOf`) and applying it to the named entry in `<agentDir>/providers.json` (`agentDir` honours `PI_CODING_AGENT_DIR`, default `~/.pi/agent`). The endpoint SHALL **upsert**: a name not present in the file SHALL be created. The provider name SHALL be taken from the URL segment: callers percent-encode it (provider names may contain characters that are otherwise path-significant) and the server SHALL decode the segment once and use the decoded value verbatim as the `providers.json` key, without further normalisation. A name that cannot survive the path (for example `..`) is not addressable through these routes; the retained whole-map write remains available for it.

Field semantics SHALL be explicit, not implied by "partial": an omitted `baseUrl`, `api`, `apiKey`, `block` or `copyOf` SHALL preserve the stored value; an `apiKey` equal to the masked sentinel `***` SHALL preserve the stored value; only an explicit non-sentinel value SHALL replace one. Stored entry fields the body cannot set (unknown keys) SHALL be kept.

`block` holds the entry's advanced settings in pi's provider-config shape and SHALL follow the `provider-overrides` rules for a block: value classes, `ENV_MASK_MARKER` masking on read and restore keys on write, normalisation of empty fields, pi's two validation layers (schema and composer rules), no new or changed command value, no new or changed userinfo, no self-pointing `baseUrl` at any depth. `ENV_MASK_MARKER` SHALL be accepted only inside `block`; the entry's `apiKey` keeps the `***` sentinel. For an entry without `copyOf`, `block` SHALL NOT hold `baseUrl`, `apiKey` or `api`, which stay entry fields (400 `providers.block_field_owned_by_entry`). A copy's endpoint lives in `block.baseUrl`.

A refused `block` SHALL write nothing and SHALL answer with the `provider-overrides` codes under the `providers.` prefix: 400 `providers.prototype_key`, `providers.duplicate_model_id`, `providers.orphan_mask`, `providers.userinfo_refused`, `providers.command_refused`, `providers.rejected_by_pi` (with pi's message); 413 `providers.too_large` for a raw request body over 256 KiB; 503 `providers.validator_missing` when pi's validator cannot be imported. A self-pointing `baseUrl`, at entry level or at any depth in `block`, SHALL answer 400 `RECURSIVE_PROXY`.

`revision` is a hash of the stored entry. When present and not matching the stored entry under the write lock, the server SHALL answer 409 `providers.stale_revision` and write nothing. When absent, the write SHALL keep last-write-wins for existing callers.

Renaming SHALL NOT be expressed through `PATCH`: the cached health is keyed by name, and no single request can express a key change. The name SHALL therefore be immutable in the Edit surface — a client SHALL NOT offer a rename that it implements as a delete plus a create, because a rejected second request would leave the original entry destroyed. Renaming is achieved by adding the new endpoint and removing the old one, in that order, as two deliberate operator actions.

`copyOf` SHALL be accepted only when the request creates the entry: it SHALL name a built-in provider id of the installed pi (else 400 `providers.copy_of_unknown`), the name SHALL be a valid copy id (else 400 `providers.name_invalid`), and the created name SHALL NOT equal any provider id the server's registry knows — built-in, `models.json` or custom (else 409 `providers.id_taken`). An update SHALL NOT change `copyOf` (400 `providers.copy_of_immutable`); an update of an existing copy SHALL NOT be refused as taken.

`PUT /api/providers` SHALL be retained for any whole-map caller and SHALL carry every stored entry field it does not set (`block`, `copyOf`, unknown keys) through unchanged (see "Writes preserve every non-provider key in the file").

#### Scenario: Update one provider without resending the others

- **WHEN** the file holds `proxy` and `vllm`, and a client sends `PATCH /api/providers/proxy` with `{ baseUrl: "https://new" }`
- **THEN** `proxy.baseUrl` SHALL be updated
- **AND** `vllm` SHALL remain in the file unchanged

#### Scenario: PATCH creates an absent provider

- **WHEN** the file holds no `vllm` entry and a client sends `PATCH /api/providers/vllm` with a base URL, api type, and key
- **THEN** the entry SHALL be created

#### Scenario: Omitted fields preserve stored values

- **WHEN** a client sends `PATCH /api/providers/proxy` with only `{ api: "openai-completions" }` and `proxy` holds a `block`
- **THEN** the stored `baseUrl`, `apiKey` and `block` SHALL be unchanged

#### Scenario: Masked sentinel preserves the stored key

- **WHEN** a client sends `apiKey: "***"` for an existing provider
- **THEN** the stored key SHALL be preserved and the literal sentinel SHALL NOT be persisted

#### Scenario: Masked sentinel on an absent provider is not persisted

- **WHEN** a client sends `apiKey: "***"` for a provider not present in the file
- **THEN** the server SHALL NOT persist the literal `***` as the key

#### Scenario: Name is not editable in place

- **WHEN** the operator edits an existing custom endpoint
- **THEN** the name SHALL NOT be editable in that surface
- **AND** no write SHALL delete an entry in order to re-create it under another name

#### Scenario: Blank name in the path is rejected

- **WHEN** a client sends `PATCH /api/providers/%20`
- **THEN** the server SHALL reject the request
- **AND** SHALL NOT write the file

#### Scenario: Self-pointing base URL is rejected

- **WHEN** the submitted `baseUrl`, or any `baseUrl` in `block`, points back at the dashboard's own proxy endpoint
- **THEN** the server SHALL reject the write with 400 `RECURSIVE_PROXY` on the same terms as the whole-map write

#### Scenario: Copy name collides with a built-in

- **WHEN** a client creates `openai-codex` with `copyOf: "openai"` and pi has a built-in `openai-codex`
- **THEN** the server SHALL answer 409 `providers.id_taken` and write nothing

#### Scenario: Editing an existing copy is not a collision

- **WHEN** a client sends `PATCH /api/providers/google-vertex-global` with a new `block.baseUrl` and no `copyOf`
- **THEN** the entry SHALL be updated and its `copyOf` kept

#### Scenario: Masked header in a block keeps its value

- **WHEN** a client sends `block: { headers: { "X-Proxy-Token": "••••••••" } }` for an existing copy
- **THEN** the stored `X-Proxy-Token` value SHALL be kept

#### Scenario: Block pi would reject is refused

- **WHEN** a client sends `block: { authHeader: "yes" }`
- **THEN** the server SHALL answer 400 `providers.rejected_by_pi` with pi's schema message and write nothing

#### Scenario: Block may not hold entry fields

- **WHEN** a client sends `block: { baseUrl: "https://other" }` for the custom endpoint `proxy`
- **THEN** the server SHALL answer 400 `providers.block_field_owned_by_entry` and write nothing

#### Scenario: Stale revision is refused

- **WHEN** a client sends a `revision` read before another write changed `proxy`
- **THEN** the server SHALL answer 409 `providers.stale_revision` and write nothing

#### Scenario: Mask marker outside a block is not a key

- **WHEN** a client sends `apiKey: "••••••••"`
- **THEN** the server SHALL NOT treat it as a request to keep the stored key

#### Scenario: Orphan mask in a block is refused

- **WHEN** a client sends `block: { headers: { "X-New": "••••••••" } }` and `proxy` stores no `X-New` header
- **THEN** the server SHALL answer 400 `providers.orphan_mask` and write nothing

#### Scenario: Oversized block body is refused

- **WHEN** the raw `PATCH` body is larger than 256 KiB
- **THEN** the server SHALL answer 413 `providers.too_large` and write nothing

#### Scenario: Block validator missing fails closed

- **WHEN** a client sends a `block` and pi's `model-config.js` cannot be imported
- **THEN** the server SHALL answer 503 `providers.validator_missing` and write nothing

### Requirement: Single-provider delete endpoint

The server SHALL expose `DELETE /api/providers/:name`, removing the named entry from `~/.pi/agent/providers.json`. Deleting a name that is not present SHALL NOT be an error condition that leaves the file in a different state than deleting one that is — in both cases the post-condition is that the name is absent.

#### Scenario: Delete removes only the named provider

- **WHEN** the file holds `proxy` and `vllm` and a client sends `DELETE /api/providers/proxy`
- **THEN** `proxy` SHALL be absent
- **AND** `vllm` SHALL remain unchanged

#### Scenario: Delete of an absent provider

- **WHEN** a client deletes a name that is not in the file
- **THEN** the server SHALL report success and the remaining entries SHALL be unchanged

### Requirement: Writes preserve every non-provider key in the file

`providers.json` also carries the operator's role configuration (`roles`, `rolePresets`, `activePreset`) and MAY carry further top-level keys. A single-provider write SHALL preserve **every** top-level key other than the one it edits. A write that replaces the file with only its `providers` map SHALL NOT occur. Within `providers`, the whole-map `PUT /api/providers` SHALL carry every stored entry field it does not set — `block`, `copyOf` and unknown keys — through unchanged for every entry it keeps; it SHALL NOT rebuild entries as `{ baseUrl, apiKey, api }` only.

#### Scenario: Role configuration survives a provider write

- **WHEN** the file holds `roles`, `rolePresets`, and `activePreset` alongside `providers`, and a client sends `PATCH /api/providers/proxy`
- **THEN** `roles`, `rolePresets`, and `activePreset` SHALL be deep-equal to their pre-write values

#### Scenario: Role configuration survives a delete

- **WHEN** a client sends `DELETE /api/providers/proxy` on the same file
- **THEN** the non-provider keys SHALL be unchanged

#### Scenario: Whole-map PUT keeps a copy

- **WHEN** the file holds the copy `google-vertex-global` with `copyOf` and `block`, and a client sends `PUT /api/providers` with the map from `GET /api/providers`
- **THEN** `google-vertex-global` SHALL keep its `copyOf` and `block` deep-equal to their pre-write values

### Requirement: Single-provider writes are atomic and do not interleave a read with a write

`PATCH` and `DELETE` SHALL write the file atomically (write-then-rename), and SHALL perform the read of the existing file and the write of the new content with no intervening asynchronous work, so two requests to the same server process cannot lose-update each other. Concurrency with a *different* process editing the same file is out of scope; the file carries no lock.

#### Scenario: Two concurrent single-provider writes both land

- **WHEN** two requests write different providers at the same time
- **THEN** both providers SHALL be present in the resulting file

#### Scenario: Interrupted write leaves valid content

- **WHEN** a write is interrupted
- **THEN** the file SHALL contain either the previous or the new content, never a partial document

### Requirement: Single-provider writes refresh models and notify sessions

After a successful `PATCH` or `DELETE`, the server SHALL refresh its model registry and broadcast `credentials_updated` to connected pi sessions, on the same terms as the whole-map write.

#### Scenario: Add notifies sessions

- **WHEN** a custom provider is created via `PATCH`
- **THEN** the server SHALL broadcast `credentials_updated`

#### Scenario: Delete notifies sessions

- **WHEN** a custom provider is removed via `DELETE`
- **THEN** the server SHALL broadcast `credentials_updated`

### Requirement: Single-provider writes preserve other providers' cached health

Cached provider health is a set keyed by provider name, and the retention operation prunes every key outside the set it is given. A `PATCH` SHALL therefore retain the health of **all** providers that remain in the file, and a `DELETE` SHALL drop only the deleted provider's entry. A single-provider write SHALL NOT clear another provider's health pill.

#### Scenario: Editing one provider does not clear another's pill

- **WHEN** `proxy` and `vllm` both have cached health and `proxy` is updated
- **THEN** `vllm`'s cached health SHALL be unchanged

#### Scenario: Deleting a provider drops only its own health

- **WHEN** `proxy` is deleted
- **THEN** its cached health SHALL be dropped
- **AND** `vllm`'s SHALL remain

### Requirement: Single-provider routes are tiered and manifest-bound

`PATCH /api/providers/:name` and `DELETE /api/providers/:name` SHALL each carry a route-tier entry at the same tier as the existing whole-map write, and SHALL each be bound in the MCP tool manifest or explicitly denylisted. An unlisted route is not rejected at runtime, so the binding is the enforcement.

#### Scenario: Both routes carry a tier

- **WHEN** the route tier table is read
- **THEN** it SHALL contain an entry for each of the two routes

#### Scenario: Both routes are manifest-bound or denylisted

- **WHEN** the manifest-completeness check runs over `/api/*`
- **THEN** it SHALL find each route bound or explicitly denylisted

### Requirement: The single-provider write does not block on the upstream probe

The whole-map write awaits an upstream probe per provider before responding. Because a single-provider write happens on every edit, `PATCH` SHALL respond without awaiting the probe: it SHALL probe only the provider it touched, and the client SHALL render a pending health state that reconciles from the cached health once the probe lands.

The probe SHALL be fully detached from the response: with an upstream that never answers, `PATCH` SHALL still respond at **p95 < 300 ms**. The client SHALL reconcile by issuing **one** health read approximately 2 s after the write response — not a poll loop, and not a wait on the probe.

#### Scenario: Response does not wait for the probe

- **WHEN** a provider is saved whose upstream accepts the connection and never responds
- **THEN** the write response SHALL arrive at p95 under 300 ms
- **AND** SHALL NOT be delayed by the probe timeout

#### Scenario: Only the touched provider is probed

- **WHEN** one provider of five is updated
- **THEN** exactly one upstream probe SHALL be issued

#### Scenario: The client learns the probe is pending and reconciles

- **WHEN** a single-provider write returns before its probe has landed
- **THEN** the written row SHALL render a pending health state
- **AND** the client SHALL perform exactly one health read about 2 s after the write response
- **AND** the row SHALL reconcile to the health that read returns

### Requirement: Single-provider models refresh endpoint

The server SHALL expose `POST /api/providers/:name/refresh` that re-fetches one custom provider's model list without changing `providers.json`. For a name present in `providers.json#providers` without `copyOf` it SHALL: broadcast `credentials_updated` carrying `refreshProviders: [name]` to connected pi sessions, refresh the server model registry, re-probe that provider's endpoint, cache the probe result as the provider's health, and respond `200` with `{ success: true, health }`. The response SHALL await the probe (bounded by the probe timeout) so the caller sees the fresh model count. An unknown name SHALL respond `404` and broadcast nothing. A copy (an entry with `copyOf`) has no discovery: it SHALL respond `400` `providers.copy_has_no_discovery` and broadcast nothing. A corrupt `providers.json` SHALL respond `409` with the same refusal body as the write routes. The route SHALL write nothing to `providers.json` and SHALL never include an API key in its response body or log output. The server model-registry refresh MAY re-discover every custom provider; only the session-side re-discovery is scoped to the named provider.

#### Scenario: Refresh re-probes and returns fresh health

- **WHEN** `POST /api/providers/proxy/refresh` is called and `proxy` exists
- **AND** its endpoint now lists 7 models
- **THEN** the response SHALL be `200` with `health.ok === true` and `health.modelCount === 7`
- **AND** `GET /api/providers` SHALL return the same cached health for `proxy`

#### Scenario: Refresh notifies sessions with the provider scope

- **WHEN** `POST /api/providers/proxy/refresh` succeeds
- **THEN** the server SHALL broadcast `credentials_updated` with `refreshProviders` equal to `["proxy"]`

#### Scenario: Unknown provider

- **WHEN** `POST /api/providers/missing/refresh` is called and `missing` is not in `providers.json`
- **THEN** the response SHALL be `404`
- **AND** no `credentials_updated` SHALL be broadcast

#### Scenario: Unreachable endpoint

- **WHEN** the provider's endpoint is unreachable
- **THEN** the response SHALL be `200` with `health.ok === false` and an error message
- **AND** sessions SHALL still be notified

#### Scenario: File is not modified

- **WHEN** a refresh completes
- **THEN** `providers.json` content and mtime SHALL be unchanged

#### Scenario: Refresh on a copy

- **WHEN** `POST /api/providers/google-vertex-global/refresh` is called and the entry has `copyOf`
- **THEN** the response SHALL be `400` `providers.copy_has_no_discovery`
- **AND** no `credentials_updated` SHALL be broadcast and no probe SHALL be sent

### Requirement: Models refresh route is tiered and manifest-bound

`POST /api/providers/:name/refresh` SHALL carry a route-tier entry at the same tier as the single-provider write routes and SHALL be bound in the MCP tool manifest or explicitly denylisted.

#### Scenario: Route carries a tier

- **WHEN** the route tier table is read
- **THEN** it SHALL contain an entry for `POST /api/providers/:name/refresh`

#### Scenario: Route is manifest-bound or denylisted

- **WHEN** the manifest-completeness check runs over `/api/*`
- **THEN** it SHALL find the route bound or explicitly denylisted

### Requirement: Custom-endpoint rows offer a Refresh models control

Each custom-endpoint row in Settings → Providers SHALL render a **Refresh models** button outside edit mode. The button SHALL be disabled while a refresh for that row is in flight or the row's removal is pending, so repeated activation issues one request. Activating it SHALL call the refresh endpoint for that row's provider, disable the button and show an in-flight indicator until the response, then render the returned health in that row's health pill and notify the settings catalogue that provider models changed. A failed request SHALL render an inline error on the row and leave the row interactive.

#### Scenario: Refresh updates the row pill

- **WHEN** the user clicks Refresh models on the `proxy` row
- **AND** the endpoint returns `health.modelCount === 7`
- **THEN** the button SHALL be disabled with an in-flight indicator until the response
- **AND** the `proxy` pill SHALL then show 7 models

#### Scenario: Double activation issues one request

- **WHEN** the user clicks Refresh models twice before the first response
- **THEN** exactly one refresh request SHALL be sent

#### Scenario: Refresh failure is inline

- **WHEN** the refresh request fails (network error or non-2xx)
- **THEN** the row SHALL show an inline error
- **AND** the button SHALL be enabled again

### Requirement: Read one provider entry

The server SHALL expose `GET /api/providers/:name` returning the stored entry with `apiKey` masked as `GET /api/providers` masks it (`***`), `block` masked per the `provider-overrides` rules (`ENV_MASK_MARKER` for literal secrets, references and commands as text), `copyOf` when set, and `revision` (a hash of the stored entry). An unknown name SHALL answer 404. The route SHALL be `operate` tier and bound in the MCP tool manifest like `PATCH /api/providers/:name`. It SHALL log provider and outcome, never values.

#### Scenario: Masked block and revision

- **WHEN** `proxy` stores `apiKey: "sk-1"` and `block: { headers: { "X-Token": "t1", "X-Team": "$TEAM" } }`
- **THEN** the response SHALL carry `apiKey: "***"`, `X-Token: "••••••••"`, `X-Team: "$TEAM"` and a `revision`

#### Scenario: Unknown entry

- **WHEN** a client sends `GET /api/providers/missing`
- **THEN** the response SHALL be 404

#### Scenario: Route carries a tier and a manifest binding

- **WHEN** the route tier table and the manifest-completeness check are read
- **THEN** `GET /api/providers/:name` SHALL be `operate` tier and bound in the MCP manifest
