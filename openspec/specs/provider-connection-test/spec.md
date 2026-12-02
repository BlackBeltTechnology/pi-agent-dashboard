## Purpose

Verify a custom LLM provider's `baseUrl` + `apiKey` + `api` combination against the
upstream `/models`-style endpoint, and surface the resulting health (connected /
auth-error / unreachable / not-tested) in Settings → Providers.

## Requirements

### Requirement: Server exposes POST /api/providers/test

The dashboard server SHALL expose `POST /api/providers/test` behind the localhost/auth network guard. The endpoint accepts `{ name?: string, baseUrl: string, apiKey: string, api: string }` and performs a live HTTP probe against the provider using the per-API-type request shape, returning a structured pass/fail result. The probe SHALL NOT follow HTTP redirects, so the provider credential is only ever sent to the configured base URL. Base URLs compare normalised: lower-case scheme/host, default port elided, one trailing `/` stripped, query/fragment dropped; userinfo and a trailing-dot host are kept. A Base URL that is not an absolute http(s) URL is refused without a request.

#### Scenario: openai-completions probe succeeds
- **WHEN** the endpoint receives `{ baseUrl: "https://api.example.com/v1", apiKey: "sk-abc", api: "openai-completions" }`
- **AND** `GET https://api.example.com/v1/models` with header `Authorization: Bearer sk-abc` returns HTTP 200 with a body `{ data: [ { id: "m1" }, { id: "m2" }, ... ] }`
- **THEN** the response SHALL be `{ ok: true, status: 200, modelCount: 2, sample: ["m1", "m2"] }` (sample limited to the first 5 ids)

#### Scenario: anthropic-messages probe uses x-api-key header
- **WHEN** `api` is `anthropic-messages`
- **THEN** the probe SHALL issue `GET {baseUrl}/v1/models` with headers `x-api-key: <apiKey>` and `anthropic-version: 2023-06-01`
- **AND** SHALL NOT include an `Authorization: Bearer` header

#### Scenario: google-generative-ai probe uses key query param
- **WHEN** `api` is `google-generative-ai`
- **THEN** the probe SHALL issue `GET {baseUrl}/models?key=<urlEncodedApiKey>` with no Authorization header

#### Scenario: Provider returns 401
- **WHEN** the upstream provider returns HTTP 401
- **THEN** the response SHALL be `{ ok: false, status: 401, error: "<excerpt of response body, truncated to 500 chars>" }`

#### Scenario: Provider returns non-2xx non-auth error
- **WHEN** the upstream returns HTTP 404, 500, or any other non-2xx status
- **THEN** the response SHALL be `{ ok: false, status: <status>, error: "<body excerpt>" }`

#### Scenario: Network error or timeout
- **WHEN** the fetch fails with a network error (DNS, TCP refused) OR the probe exceeds the 8-second timeout
- **THEN** the response SHALL be `{ ok: false, error: "<error message>" }` with no `status` field
- **AND** the server process SHALL NOT crash or leak the AbortController

#### Scenario: apiKey value is a $ENV_VAR reference
- **WHEN** the submitted `apiKey` is `"$MY_LLM_KEY"`, `process.env.MY_LLM_KEY` is set, and a saved provider has `apiKey` `"$MY_LLM_KEY"` and the same `baseUrl` as the request
- **THEN** the probe SHALL resolve the env var and use its value in the upstream request
- **WHEN** the env var is unset
- **THEN** the response SHALL be `{ ok: false, error: "Environment variable MY_LLM_KEY is not set" }` with no upstream request issued
- **WHEN** no saved provider with that `$MY_LLM_KEY` key has the request's `baseUrl`
- **THEN** the response SHALL be `{ ok: false, error: "Environment-variable keys can only be tested with the Base URL saved with them" }` with no upstream request issued

#### Scenario: apiKey value is the REDACTED sentinel
- **WHEN** the submitted `apiKey` is `"***"` AND a `name` field is provided AND `~/.pi/agent/providers.json` contains an entry for that name whose `baseUrl` equals the request's `baseUrl`
- **THEN** the server SHALL read the live `apiKey` from the file for that provider name and use it for the probe (never including it in the response)
- **WHEN** `apiKey` is `"***"` AND no matching entry exists in providers.json
- **THEN** the response SHALL be `{ ok: false, error: "No saved API key for provider \"<name>\"" }`
- **WHEN** `apiKey` is `"***"` AND the saved entry's `baseUrl` differs from the request's
- **THEN** the response SHALL be `{ ok: false, error: "Re-enter the API key to test a changed Base URL" }` with no upstream request issued
- **WHEN** `apiKey` is `"***"` AND the request `baseUrl` differs from the saved one only by letter case of scheme/host, a trailing `/`, a default port or a query string
- **THEN** the saved key SHALL be used and the probe SHALL be issued

#### Scenario: Base URL that is not an http(s) URL

- **WHEN** the request `baseUrl` is `not a url` or a relative `/v1`
- **THEN** the response SHALL be `{ ok: false, error: "Base URL is not a valid URL" }` with no upstream request
- **WHEN** it uses another scheme such as `ftp://h/` or `file:///etc`
- **THEN** the response SHALL be `{ ok: false, error: "Base URL must use http or https" }` with no upstream request

#### Scenario: Normalisation does not hide a changed Base URL

- **WHEN** `apiKey` is `"***"` and the request `baseUrl` differs from the saved one by userinfo (`https://u:p@h/v1`), a second trailing `/` (`https://h/v1//`) or a trailing-dot host (`https://h./v1`)
- **THEN** the response SHALL be `{ ok: false, error: "Re-enter the API key to test a changed Base URL" }` with no upstream request

#### Scenario: Response never echoes the apiKey
- **WHEN** the endpoint returns any response (success or failure)
- **THEN** the response body SHALL NOT contain the raw `apiKey` value, the `Authorization` header, or any resolved env var value

#### Scenario: Endpoint rejects non-local unauthenticated requests
- **WHEN** the request arrives from a non-loopback, non-bypassed, non-authenticated origin
- **THEN** the network guard SHALL reject the request before any upstream probe is issued

#### Scenario: Provider answers with a redirect
- **WHEN** the probe target answers `302` with `Location` pointing at another host
- **THEN** the response SHALL be `{ ok: false, error: "<message naming the redirect>" }` with no `status` field
- **AND** no request (and so no `x-api-key`, `Authorization` or `key` value) SHALL reach the redirect target

### Requirement: Test button on the custom-endpoint surface

The custom-endpoint pane of the Add-provider dialog, and the main pane of the provider dialog opened by Edit on a custom-endpoint row, SHALL each display a **Test** button. Clicking it SHALL invoke `POST /api/providers/test` with the surface's current unsaved values and display an inline status pill beneath the fields. The row's **Refresh models** button SHALL stay on the row.

#### Scenario: Test is available in the row's Edit state

- **WHEN** the operator activates Edit on a saved custom-endpoint row
- **THEN** the provider dialog's main pane SHALL show a Test button
- **AND** clicking it SHALL probe the surface's current values without writing

#### Scenario: Test button enabled state
- **WHEN** both `baseUrl` and `apiKey` fields are non-empty
- **THEN** the Test button SHALL be enabled

#### Scenario: Test button disabled state
- **WHEN** either `baseUrl` or `apiKey` is empty
- **THEN** the Test button SHALL be disabled and SHALL show a tooltip `"Enter Base URL and API Key first"`

#### Scenario: Testing in progress
- **WHEN** the user clicks Test
- **THEN** the button SHALL switch to a disabled loading state with a spinner and label `"Testing\u2026"`
- **AND** the surface SHALL display an inline status pill with text `"Testing\u2026"`

The failure/success pill uses the single visual contract defined by the
"Settings → Providers renders a health pill" requirement below (connected green /
auth-error yellow with the HTTP status / unreachable red), with the verbatim
`error` string on a monospace line beneath on failure.

#### Scenario: Test succeeds
- **WHEN** the server responds with `{ ok: true, modelCount: N, sample: [...] }`
- **THEN** the status pill SHALL show a green check with text `"Connected \u00b7 N models"` (or `"Connected"` when `modelCount` is 0 or missing)
- **AND** the pill SHALL fall back to the row's cached health when the user edits a field (baseUrl / apiKey / api)

#### Scenario: Test fails with HTTP status
- **WHEN** the server responds with `{ ok: false, status: 401, error: "..." }`
- **THEN** the status pill SHALL show a yellow pill reading the status code `"401"`
- **AND** the verbatim `error` string SHALL render on a monospace line beneath the pill

#### Scenario: Test fails with network error
- **WHEN** the server responds with `{ ok: false, error: "fetch failed: ECONNREFUSED" }` (no `status`)
- **THEN** the status pill SHALL show a red `"Unreachable"` pill
- **AND** the verbatim `error` string SHALL render on a monospace line beneath the pill

#### Scenario: Test works for already-saved providers
- **WHEN** the user clicks Test while editing a saved provider (apiKey field shows the `***` placeholder)
- **THEN** the client SHALL send `{ name, baseUrl, apiKey: "***", api }` to the endpoint
- **AND** the server SHALL resolve the real key from `providers.json` and probe upstream
- **AND** the client SHALL show the resulting success/failure pill

#### Scenario: Changed Base URL with a masked key
- **WHEN** the user edits the Base URL (beyond case, trailing `/`, default port or query) and clicks Test with the `***` placeholder
- **THEN** the server SHALL refuse with `"Re-enter the API key to test a changed Base URL"` and issue no upstream request

#### Scenario: Test does not write
- **WHEN** the user clicks Test
- **THEN** the client SHALL NOT issue any provider write

#### Scenario: Save is independent of Test
- **WHEN** the user clicks Test
- **THEN** the client SHALL NOT call `PUT /api/providers`
- **AND** the Settings Save Bar SHALL NOT open as a result of the Test
- **AND** the outcome of Test SHALL NOT gate whether the provider can be submitted

#### Scenario: Refresh models stays on the row

- **WHEN** the connected list renders a custom-endpoint row
- **THEN** its Refresh models button SHALL be on the row, outside the dialog

### Requirement: Provider health is probed on save and cached

When a provider is saved — through the whole-map write or a single-provider write — the server SHALL run the same `probeProvider`
check used by `POST /api/providers/test` and store the result as that provider's cached health
`{ ok, status, error, modelCount, testedAt }`. The `POST /api/providers/test` handler SHALL also
store its result into the same cache. The server SHALL NOT probe on any panel-open/read path and
SHALL NOT run a background/periodic health poll.

A single-provider write SHALL probe **only the provider it touched**, and SHALL NOT delay its response on the probe; the probe result lands in the cache and is read on the next health read. A single-provider write SHALL NOT discard another provider's cached health.

The cached health SHALL be readable under the same auth posture as `/api/providers` (either folded
into the providers read payload or a sibling read), and SHALL NOT include the provider's API key or
any credential material.

#### Scenario: Save probes and caches

- **WHEN** a provider is saved
- **THEN** the server SHALL run `probeProvider` for it
- **AND** store `{ ok, status, error, modelCount, testedAt }` as that provider's cached health

#### Scenario: A single-provider write probes only that provider

- **WHEN** one provider of five is saved through a single-provider write
- **THEN** exactly one probe SHALL be issued
- **AND** the response SHALL NOT wait for it
- **AND** the other four providers' cached health SHALL be unchanged

#### Scenario: Test updates the cache

- **WHEN** the user invokes `POST /api/providers/test` for a provider
- **THEN** the returned result SHALL be stored as that provider's cached health

#### Scenario: No probe on read

- **WHEN** the Settings → Providers panel reads provider health
- **THEN** the server SHALL return the cached result without issuing a new probe

#### Scenario: Cached health carries no credentials

- **WHEN** provider health is read
- **THEN** the payload SHALL NOT contain the provider's API key or other credential material

### Requirement: Settings → Providers renders a health pill

Each **custom-endpoint** row in Settings → Providers SHALL render a health pill derived from the
provider's cached health, in one of four registers. Rows backed by a credential rather than by an
endpoint (subscription, API key, environment) have no probe defined for them and SHALL NOT render a
health pill — rendering one would report "not tested" permanently.

Registers:

- **Connected** (green): `ok: true` — SHALL show the model count (e.g. "Connected · 142 models").
- **Error** (yellow): `ok: false` with an HTTP `status` — SHALL show the status code (e.g. "401").
- **Unreachable** (red): `ok: false` with no `status` (DNS/timeout/connection failure).
- **Not tested** (neutral): no cached health yet for that provider.

When the cached health is not `ok`, the row SHALL render the verbatim `error` string on a second
line beneath the pill, in a monospace register, so the raw cause is visible (not only the code).

The Test button SHALL update the pill (and the error line) from its response without requiring a
page reload.

Design mockup: `mockups/selector-decisions.html` decisions D2 (pill source) and D3 (outcomes +
verbatim error line).

#### Scenario: Connected pill

- **WHEN** a provider's cached health is `{ ok: true, modelCount: 142 }`
- **THEN** its row SHALL show a green pill with the model count
- **AND** SHALL NOT render an error line

#### Scenario: Auth-error pill with message

- **WHEN** a provider's cached health is `{ ok: false, status: 401, error: "invalid x-api-key" }`
- **THEN** its row SHALL show a yellow pill reading the status code
- **AND** SHALL render `invalid x-api-key` on a second line beneath the pill

#### Scenario: Unreachable pill with message

- **WHEN** a provider's cached health is `{ ok: false, error: "getaddrinfo ENOTFOUND …" }` with no `status`
- **THEN** its row SHALL show a red "Unreachable" pill
- **AND** SHALL render the raw error string on a second line

#### Scenario: Never-probed provider

- **WHEN** a custom-endpoint provider has no cached health
- **THEN** its row SHALL show a neutral "not tested" pill and no error line

#### Scenario: Credential rows carry no pill

- **WHEN** a subscription, API-key, or environment row renders
- **THEN** it SHALL NOT render a health pill

#### Scenario: A pending write shows a pending pill

- **WHEN** a custom endpoint has just been saved and its probe has not yet landed
- **THEN** its row SHALL show a pending state
- **AND** the client SHALL issue exactly one health read about 2 s after the write response
- **AND** the row SHALL reconcile to the health that read returns

#### Scenario: Test updates the pill live

- **WHEN** the user clicks Test and the response differs from the current pill
- **THEN** the pill (and error line) SHALL update from the response without a reload

### Requirement: Probe secrets and targets are bound to saved configuration

On `POST /api/providers/test`, a `***` or `$ENV` secret SHALL resolve only for a saved provider whose Base URL matches the request's. Every provider probe (the Test route, the probe after a save or refresh, and model discovery) SHALL vet its target before any request: a host resolving to a link-local or cloud-metadata address, or to the dashboard's own port on a local address, is refused without a request within the probe's 8-second budget. Loopback and private-LAN targets stay allowed.

#### Scenario: Metadata target is refused

- **WHEN** the request `baseUrl` resolves into `169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254` (or an IPv4-mapped form), for example `http://169.254.169.254/latest`, with a literal `apiKey`
- **THEN** the response SHALL be `{ ok: false, error: "provider target is a link-local or metadata address" }` and no request SHALL be issued

#### Scenario: Dashboard's own port is refused

- **WHEN** the request `baseUrl` is `http://127.0.0.1:<dashboard port>`
- **THEN** the response SHALL be `{ ok: false, error: "provider target is this dashboard" }` and no request SHALL be issued

#### Scenario: Refusals apply in a fixed order

- **WHEN** several refusals hold for one request
- **THEN** the invalid-URL refusal SHALL win, then the secret-binding refusal, then "Environment variable X is not set", then the target vet
- **AND** an unsaved `$X` SHALL answer the binding error whether or not `X` is set

#### Scenario: A stalled DNS lookup is bounded

- **WHEN** the target host's DNS lookup does not answer
- **THEN** the probe SHALL end at the 8-second budget with `{ ok: false, error }` and no `status`, and no request SHALL be issued

#### Scenario: Local provider stays testable

- **WHEN** the request `baseUrl` is `http://localhost:11434/v1`
- **THEN** the probe SHALL be issued as before

#### Scenario: Saving a provider with a metadata Base URL sends no key

- **WHEN** a provider is saved with `baseUrl` `http://169.254.169.254/` and `apiKey` `"$ANY_ENV"`
- **THEN** the probe after the save SHALL be refused without a request, the cached health SHALL be `ok: false` with the refusal text, and model discovery for it SHALL return no models

#### Scenario: Saved-provider key resolution is unchanged

- **WHEN** the server probes or discovers a saved provider whose Base URL passes the vet
- **THEN** its `$ENV` or literal key SHALL resolve exactly as before

### Requirement: Probe sends the entry's block auth fields

`POST /api/providers/test` SHALL probe with the entry's `baseUrl` and `apiKey` plus the auth fields of its `block`: every `block.headers` entry is sent, and `block.authHeader: true` sends the key as `Authorization: Bearer`. A masked header value (`ENV_MASK_MARKER`) SHALL be restored from the saved entry by header name. A changed header value sent with the masked key `***` SHALL be refused as a changed Base URL is, with a message to re-enter the API key, and SHALL issue no upstream request. Header values SHALL NOT appear in the response or in logs. Copies (`copyOf`) are not probed.

#### Scenario: Block headers reach the probe

- **WHEN** `proxy` holds `block: { headers: { "X-Team": "t" }, authHeader: true }` and the user clicks Test
- **THEN** the probe request SHALL carry `X-Team: t` and `Authorization: Bearer <key>`

#### Scenario: Changed header with a masked key

- **WHEN** the user changes `X-Team` and clicks Test with the `***` key placeholder
- **THEN** the server SHALL refuse with the re-enter-the-key message and issue no upstream request
