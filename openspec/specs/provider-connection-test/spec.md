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
auth-error yellow with the HTTP status / unreachable red), with one line beneath on failure that
says what failed in words and offers Copy details holding the verbatim `error` string.

#### Scenario: Test succeeds
- **WHEN** the server responds with `{ ok: true, modelCount: N, sample: [...] }`
- **THEN** the status pill SHALL show a green check with text `"Connected \u00b7 N models"` (or `"Connected"` when `modelCount` is 0 or missing)
- **AND** the pill SHALL fall back to the row's cached health when the user edits a field (baseUrl / apiKey / api)

#### Scenario: Test fails with HTTP status
- **WHEN** the server responds with `{ ok: false, status: 401, error: "..." }`
- **THEN** the status pill SHALL show a yellow pill reading the status code `"401"`
- **AND** a line beneath the pill SHALL offer Copy details holding the verbatim `error` string

#### Scenario: Test fails with network error
- **WHEN** the server responds with `{ ok: false, error: "fetch failed: ECONNREFUSED" }` (no `status`)
- **THEN** the status pill SHALL show a red `"Unreachable"` pill
- **AND** a line beneath the pill SHALL offer Copy details holding the verbatim `error` string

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

Every row in Settings → Providers "Connected" SHALL render a health pill derived from the row's cached health: subscription, account, API-key, environment, custom-endpoint and copy rows alike. A custom endpoint's pill shows its completion-test result when it has one, except a `not-usable` or `not-testable` result, which leaves the `/models` probe pill in place and shows its reason beneath.

Probe registers (custom endpoints, from the `/models` probe):

- **Connected** (green): `ok: true` — SHALL show the model count (e.g. "Connected · 142 models").
- **Error** (yellow): `ok: false` with an HTTP `status` — SHALL show the status code (e.g. "401").
- **Unreachable** (red): `ok: false` with no `status` (DNS/timeout/connection failure).

Completion-test registers (every row kind), each with its own word:

- **Responds** (green): `outcome: "ok"`.
- **Testing…** (info, progress icon): the row is marked `testing`; **Waiting for models…** (info): a `pending` answer.
- **Rate-limited** (yellow), **Model unavailable** (yellow), **Not usable** (yellow, with the reason).
- **Key rejected** with the status (red), **No answer** (red, timeout), **Failed** (red).
- **Not testable here** (neutral): an ambient credential the dashboard cannot test.

**Not tested** (neutral): no cached health yet for that provider.

When the cached health is not `ok`, the row SHALL render one line beneath it saying what failed in words, with the raw error available through Copy details. The Test button SHALL update the pill (and the line) from its response without requiring a page reload.

Design mockup: `mockups/selector-decisions.html` decisions D2 (pill source) and D3 (outcomes +
verbatim error line); `openspec/changes/add-provider-completion-test/mockups/2026-12-10-provider-completion-test` (completion registers).

#### Scenario: Connected pill

- **WHEN** a provider's cached health is `{ ok: true, modelCount: 142 }`
- **THEN** its row SHALL show a green pill with the model count
- **AND** SHALL NOT render an error line

#### Scenario: Auth-error pill with message

- **WHEN** a provider's cached health is `{ ok: false, status: 401, error: "invalid x-api-key" }`
- **THEN** its row SHALL show a yellow pill reading the status code
- **AND** SHALL render a line beneath the pill whose Copy details holds `invalid x-api-key`

#### Scenario: Unreachable pill with message

- **WHEN** a provider's cached health is `{ ok: false, error: "getaddrinfo ENOTFOUND …" }` with no `status`
- **THEN** its row SHALL show a red "Unreachable" pill
- **AND** SHALL render a line beneath the pill whose Copy details holds the raw error string

#### Scenario: Never-probed provider

- **WHEN** a connected provider has no cached health
- **THEN** its row SHALL show a neutral "Not tested" pill and no error line

#### Scenario: Credential rows carry no pill

(Name kept for archive continuity; the rule is reversed by add-provider-completion-test.)

- **WHEN** a subscription, API-key, or environment row renders and its provider was tested with `outcome: "ok"`
- **THEN** it SHALL render a green "Responds" pill
- **AND** a row of those kinds that was never tested SHALL render the neutral "Not tested" pill

#### Scenario: Every outcome has its own word

- **WHEN** rows render with outcomes `rate-limited`, `model-unavailable`, `not-usable`, `not-testable`, `auth-rejected`, `timeout` and `failed`
- **THEN** each pill SHALL carry a different word, so no outcome is told apart by colour alone

#### Scenario: A pending write shows a pending pill

- **WHEN** a custom endpoint has just been saved and its probe has not yet landed
- **THEN** its row SHALL show a pending state
- **AND** the client SHALL read health about 2 s after the write response
- **AND** the row SHALL reconcile to the health that read returns
- **AND** when that health reports a running completion test, further reads SHALL follow `provider-auth-ui` "Rows follow a running test"

#### Scenario: Probe pill stays when the completion test cannot run
- **GIVEN** a custom endpoint whose `/models` probe is `{ ok: true, modelCount: 7 }`
- **WHEN** its completion test answers `not-usable` because it authenticates with its own headers
- **THEN** the row SHALL keep the green "Connected · 7 models" pill
- **AND** SHALL show the reason on the line beneath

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

### Requirement: Server exposes a completion test for a connected row

The server SHALL expose `POST /api/provider-auth/test` with body `{ source: "auth" | "custom", id, model? }` behind the network guard, listed with the `operate` tier. It SHALL test the "Connected" row `id` of that source by asking one of its models for a reply through the dashboard's own model runtime. It SHALL NOT read an endpoint URL, key or header from the request.

#### Scenario: Test of a signed-in subscription
- **GIVEN** `anthropic` holds a valid OAuth credential
- **WHEN** a client posts `{ source: "auth", id: "anthropic" }`
- **THEN** the server SHALL send one completion request to a model of `anthropic`
- **AND** answer `{ ok: true, outcome: "ok", provider: "anthropic", model: "<model id>", latencyMs: <n>, testedAt: <t> }`

#### Scenario: Environment sibling row of an OAuth provider
- **GIVEN** "Connected" shows the `anthropic` subscription row and the `anthropic-api` Environment row from `ANTHROPIC_API_KEY`, set in the server's environment
- **WHEN** a client posts `{ source: "auth", id: "anthropic-api" }`
- **THEN** the test SHALL authenticate with the value of `ANTHROPIC_API_KEY`, not the OAuth credential
- **AND** its result SHALL be kept apart from the `anthropic` row's result

#### Scenario: Custom endpoint sharing an id with another provider
- **GIVEN** `providers.json` holds an entry `openai` while `openai` is also a built-in or signed-in provider
- **WHEN** a client posts `{ source: "custom", id: "openai" }` or `{ source: "auth", id: "openai" }`
- **THEN** the answer SHALL be `not-usable` with a reason saying the ids collide
- **AND** no model call SHALL be made

#### Scenario: Endpoint fields in the body are ignored
- **WHEN** the body also carries `{ baseUrl: "https://attacker.example", apiKey: "x" }`
- **THEN** no request SHALL reach `attacker.example`

#### Scenario: Not a connected row
- **WHEN** `id` names no "Connected" row of that source, for example a `providers.json` entry with an empty key
- **THEN** the server SHALL answer HTTP 404 with no model call

#### Scenario: Non-local unauthenticated request
- **WHEN** the request arrives from a non-loopback, non-bypassed, non-authenticated origin
- **THEN** the network guard SHALL reject it before any model call

### Requirement: Credentials go only to hosts the dashboard can vet

A test SHALL send a request only to a built-in provider's default host through an adapter the dashboard can bound, or to any other Base URL (custom endpoint, copy, override) through an adapter whose every request passes the dashboard's guarded HTTP fetch. Otherwise the answer SHALL be `not-testable` with the reason, with no call.

#### Scenario: Bedrock
- **WHEN** an Amazon Bedrock row is tested
- **THEN** the answer SHALL be `not-testable` with no call

#### Scenario: Overridden ChatGPT subscription host
- **GIVEN** the ChatGPT subscription provider has a Base URL override
- **WHEN** its row is tested
- **THEN** the answer SHALL be `not-testable` with no call

#### Scenario: Custom endpoint through a vetted adapter
- **WHEN** a custom endpoint using the `openai-completions` API is tested
- **THEN** every request of the test SHALL pass the guarded fetch

### Requirement: Test requests never reach a refused target

Every request sent through the guarded fetch SHALL pass the same target check the `/models` probe applies, on the request's actual URL when it is sent, and SHALL NOT follow redirects. A refused target or a redirect SHALL end the test without the credential reaching that host.

#### Scenario: Metadata Base URL
- **GIVEN** a saved custom endpoint whose Base URL is `http://169.254.169.254/v1`
- **WHEN** it is tested, manually or automatically
- **THEN** no request SHALL reach that host
- **AND** the answer SHALL NOT be `ok`

#### Scenario: Redirect to a refused host
- **WHEN** the endpoint answers the test request with `302 Location: http://127.0.0.1:<dashboard port>/`
- **THEN** the redirect SHALL NOT be followed
- **AND** the answer SHALL be `failed` with a reason saying the redirect was refused

### Requirement: Completion test answers without a call when it cannot succeed

Before any model call the server SHALL answer without spending a token: `not-testable` for a credential it cannot use here (ambient or key-file methods, an Environment row without a variable name or whose variable is unset on the server, a key command), or for a discovered custom endpoint whose candidate models are all known decision (classifier) or image models, so none is left once those are excluded (named model or not); `pending` when the runtime is not ready within a bounded wait (never cached); `not-usable` with a reason for an id collision, a custom endpoint authenticating with its own headers, a missing sign-in capability, or no usable model.

#### Scenario: Ambient credential
- **WHEN** an Environment row backed by application default credentials is tested
- **THEN** the answer SHALL be `{ ok: false, outcome: "not-testable" }` with no model call

#### Scenario: Variable unset on the server
- **GIVEN** the `anthropic-api` row names `ANTHROPIC_API_KEY`, which a session reported but the server's environment lacks
- **WHEN** it is tested
- **THEN** the answer SHALL be `not-testable` with a reason saying the variable is not set on the dashboard server
- **AND** no other credential (such as the `anthropic` OAuth credential) SHALL be used

#### Scenario: Key-file credential
- **WHEN** a stored credential without a key (for example a Vertex key file) is tested
- **THEN** the answer SHALL be `not-testable` with no model call

#### Scenario: Runtime not ready
- **WHEN** a test is requested and the model runtime is not ready after the bounded wait
- **THEN** the answer SHALL be `{ ok: false, outcome: "pending" }` with no model call, and it SHALL NOT be cached

#### Scenario: Credential the runtime cannot route
- **GIVEN** a subscription credential whose models the runtime reports as not routable
- **WHEN** it is tested
- **THEN** the answer SHALL be `{ ok: false, outcome: "not-usable", reason: "<reason in words>" }` with no model call

#### Scenario: Header-authenticated custom endpoint
- **GIVEN** a custom endpoint whose entry authenticates with its own `block.headers`
- **WHEN** it is tested
- **THEN** the answer SHALL be `not-usable` with a reason saying the dashboard's runtime does not send that endpoint's headers, with no model call

#### Scenario: Custom endpoint with only decision models
- **GIVEN** a custom endpoint `judge` whose discovered models are only `typesafe/jev-1.13` and `cloudflare/clef`, both decision models in pi's catalogue
- **WHEN** it is tested without a `model`
- **THEN** the answer SHALL be `not-testable` with a reason saying decision and image models are not tested and the endpoint has no other model, with no model call

#### Scenario: Named model on a decision-only endpoint
- **GIVEN** the custom endpoint `judge` from the previous scenario
- **WHEN** it is tested with `model: "typesafe/jev-1.13"`
- **THEN** the answer SHALL be `not-testable` with no model call, not HTTP 400

#### Scenario: Custom endpoint with only image models
- **GIVEN** a custom endpoint `painter` whose discovered models are only `flux-3-image` and `gpt-5.4-image-2`, both image-only models in pi's catalogue
- **WHEN** it is tested without a `model`
- **THEN** the answer SHALL be `not-testable` with no model call

### Requirement: Environment-variable rows are tested with a test-only key

An Environment row backed by a named variable set in the dashboard server's environment SHALL be tested with that value, used for that one call only. The value SHALL NOT be added to the dashboard's model registry, credential store or model proxy.

#### Scenario: Env key test
- **GIVEN** `OPENAI_API_KEY` is set in the dashboard server's environment and "Connected" shows the `openai` Environment row
- **WHEN** that row is tested
- **THEN** the call SHALL authenticate with the value of `OPENAI_API_KEY`

#### Scenario: Env provider stays out of the proxy
- **WHEN** an Environment row has been tested
- **THEN** the model proxy's model list SHALL NOT gain that provider's models

### Requirement: A completed reply stream is a passing test

The test SHALL send one fixed short prompt, once (no retries), with an output budget of 16 tokens, no reasoning request, and a 15 s limit. It SHALL pass when the reply stream completes with a stop reason other than error or aborted, whether or not it holds text. Failures map by the last HTTP error status: 401/403 → `auth-rejected`, 404 → `model-unavailable`, 429 → `rate-limited`; otherwise timeout → `timeout`, unknown model → `model-unavailable`, else `failed`.

#### Scenario: Reasoning model spends the budget thinking
- **WHEN** the model's stream completes with stop reason `length` and no text
- **THEN** the answer SHALL be `outcome: "ok"`

#### Scenario: Rejected key
- **WHEN** the provider answers HTTP 401
- **THEN** the answer SHALL be `{ ok: false, outcome: "auth-rejected", status: 401, error: "<scrubbed excerpt>" }`

#### Scenario: Rate limit
- **WHEN** the provider answers HTTP 429
- **THEN** the answer SHALL be `{ ok: false, outcome: "rate-limited", status: 429 }`
- **AND** exactly one request SHALL have been sent

#### Scenario: No reply in time
- **WHEN** the stream has not completed after 15 s, even after a 200 response started it
- **THEN** the request SHALL be aborted and the answer SHALL be `{ ok: false, outcome: "timeout" }`

#### Scenario: Error text is scrubbed and bounded
- **WHEN** a failure's upstream error text contains the key or any header or query value that was sent, including a refreshed token or a custom header secret
- **THEN** the returned `error` SHALL NOT contain it
- **AND** SHALL be at most 500 characters

### Requirement: Completion test model selection

A `model` named in the request SHALL be used when it is a usable model of the row. Otherwise the test SHALL use a usable model an alias ref resolves to: the preferred refs SHALL come from the alias provider's `defaultRefs("completion-test")` (the roles plugin answers every assigned role, `@fast` first, which is today's order), each resolved through the server alias service (`model.aliases`), so with the roles plugin enabled the selection SHALL be the same as before; without an alias provider no alias ref is tried and the test SHALL use its existing non-role fallback; otherwise the usable text chat model with the lowest listed cost, ties by catalogue order. Embedding, reranking, speech and image models SHALL NOT be picked. On a discovered custom endpoint (not a copy), a model SHALL NOT be a usable model when, of the model id and each of its suffixes after a `/` (for `a/b/c`: `a/b/c`, `b/c`, `c`), the longest one that pi's built-in catalogue lists is listed there only as a decision (classifier) or image model; when that id is also a chat model in the catalogue, the model stays usable. Ids compare exactly. `GET /api/provider-auth/test-models?source=&id=` SHALL return `{ auto: { model, why }, models }`.

#### Scenario: Role-mapped model wins
- **GIVEN** `@fast` resolves to `anthropic/claude-haiku-4-5`
- **WHEN** `anthropic` is tested without a `model`
- **THEN** the test SHALL use `claude-haiku-4-5`

#### Scenario: Cheapest text model without a role
- **GIVEN** no role resolves to a model of `openai`
- **WHEN** `openai` is tested without a `model`
- **THEN** the test SHALL use the usable text model with the lowest listed cost

#### Scenario: Embedding model on a custom endpoint is skipped
- **GIVEN** a custom endpoint lists `text-embedding-3-small` before `llama3.2:3b`, both at cost 0
- **WHEN** it is tested without a `model`
- **THEN** the test SHALL use `llama3.2:3b`

#### Scenario: Proxied decision model on a custom endpoint is skipped
- **GIVEN** a custom endpoint `proxy` lists `openrouter/typesafe/jev-1.13` before `glm/glm-5.3`, both at cost 0, and `typesafe/jev-1.13` is a decision model of pi's `openrouter` catalogue
- **WHEN** it is tested without a `model`
- **THEN** the test SHALL use `glm/glm-5.3`
- **AND** no request SHALL be sent for `openrouter/typesafe/jev-1.13`

#### Scenario: Decision model from another catalogue provider is skipped
- **GIVEN** a custom endpoint `local` lists `oc/jev-1.13-free` and `oc/deepseek-v4-flash-free`, both at cost 0, and `jev-1.13-free` is a decision model of pi's `opencode` catalogue
- **WHEN** its usable models are listed
- **THEN** `oc/jev-1.13-free` SHALL NOT be among them and `oc/deepseek-v4-flash-free` SHALL be

#### Scenario: Id shared with a catalogue chat model stays usable
- **GIVEN** a custom endpoint lists `openrouter/google/gemini-3-pro-image`; `google/gemini-3-pro-image` is both a chat and an image model id of pi's catalogue, and the shorter `gemini-3-pro-image` is only an image model id
- **WHEN** the endpoint's usable models are listed
- **THEN** `openrouter/google/gemini-3-pro-image` SHALL be among them

#### Scenario: Explicit model
- **WHEN** the request names `gpt-5` and `gpt-5` is a usable model of the row
- **THEN** the test SHALL use `gpt-5`

#### Scenario: Explicit model the row cannot use
- **WHEN** the request names a model that is not a usable model of the row, including a proxied decision model such as `openrouter/typesafe/jev-1.13` on an endpoint that has other usable models
- **THEN** the server SHALL answer HTTP 400 with no model call

#### Scenario: Picker data
- **WHEN** a client reads `GET /api/provider-auth/test-models?source=custom&id=local-llm`
- **THEN** the answer SHALL name the automatic model and why it was picked, and list the row's usable text models

#### Scenario: Picker omits proxied decision models
- **GIVEN** the custom endpoint `proxy` lists `openrouter/typesafe/jev-1.13`, `oc/jev-1.13-free` and `glm/glm-5.3`
- **WHEN** a client reads `GET /api/provider-auth/test-models?source=custom&id=proxy`
- **THEN** `models` SHALL list `glm/glm-5.3` and neither decision model

#### Scenario: No alias provider uses the non-role fallback
- **GIVEN** no alias provider is registered
- **WHEN** `openai` is tested without a `model`
- **THEN** the test SHALL use the usable text model with the lowest listed cost, ties by catalogue order

### Requirement: Completion tests are bounded

A request for the same row, model and credential as a running test SHALL join it. One manual request for another model SHALL wait up to 15 s and then run, else answer `busy`; further ones SHALL answer `busy`. A manual repeat of a row and model within 10 s of its last test SHALL return that result with `cached: true`. At most 2 tests SHALL run at once, and at most 6 manual tests per row per minute.

#### Scenario: Double click
- **WHEN** two test requests for the `openai` row without a `model` arrive 100 ms apart
- **THEN** exactly one model call SHALL be made and both SHALL receive the same result

#### Scenario: Picker during an automatic test
- **GIVEN** the automatic test of `local-llm` on `llama3.2:3b` is running
- **WHEN** the user runs a test of `local-llm` with `qwen2.5-coder:7b`
- **THEN** the answer SHALL be the result of a call to `qwen2.5-coder:7b`

#### Scenario: Repeated clicks
- **WHEN** a manual test of a row and model is requested 3 s after its last test ended
- **THEN** no model call SHALL be made and the answer SHALL be the last result with `cached: true`

#### Scenario: Queue bound
- **GIVEN** a test of a row is running and one request for another model is waiting
- **WHEN** a manual request for a third model arrives
- **THEN** it SHALL answer `{ ok: false, outcome: "busy" }` without a call

#### Scenario: Automatic test is never refused
- **GIVEN** a manual test of a row is running and another manual request is waiting
- **WHEN** a credential change schedules the automatic test of that row
- **THEN** the automatic test SHALL run after the running test, replacing the waiting manual request

#### Scenario: Rotating models does not bypass the limit
- **WHEN** a client requests 7 manual tests of one row with 7 different models within a minute
- **THEN** the seventh SHALL answer `busy` without a call

### Requirement: Completion test runs once after a credential change

The server SHALL test the changed "Connected" row once, automatically: the OAuth row after its sign-in, the key row after its key save, every row of a provider after its override save, and custom entries after a single or whole-map save (added and changed entries only). The row SHALL read `testing` before that request responds; the test SHALL start after the registry has loaded the change and SHALL NOT delay the response. No test on read paths, none periodic.

#### Scenario: Sign-in completes
- **WHEN** the `anthropic` sign-in flow completes
- **THEN** the first status read after completion SHALL show the `anthropic` row `testing`
- **AND** the server SHALL run one completion test of that row after the registry has loaded the credential
- **AND** the `anthropic-api` Environment row SHALL NOT be tested

#### Scenario: Key save returns the row testing
- **WHEN** an API key is saved through `PUT /api/provider-auth/api-key`
- **THEN** the row in its response SHALL be marked `testing`

#### Scenario: No false failure right after sign-in
- **WHEN** the automatic test runs after a sign-in while another registry reload is in progress
- **THEN** it SHALL see the new credential, never answering `not-usable` for a credential that was just stored

#### Scenario: Whole-map save
- **WHEN** `PUT /api/providers` adds one custom endpoint, changes another and leaves a third unchanged
- **THEN** the added and the changed entries SHALL each be tested once
- **AND** the unchanged entry SHALL NOT be tested

#### Scenario: Key saved for a provider with no Connected row
- **WHEN** an API key is saved for a package provider listed under "From packages"
- **THEN** no completion test SHALL be made

#### Scenario: No periodic test
- **WHEN** the dashboard runs for 24 hours with no credential change and no Test click
- **THEN** no completion test SHALL be made

### Requirement: Completion test results are cached per row

The server SHALL keep each row's latest result in memory, keyed by source and row id, as `{ ok, outcome, provider, model?, latencyMs?, status?, error?, reason?, testedAt }`, with running tests marked separately; never credentials or reply text, never persisted. Status rows carry optional `completion` and `testing`; `GET /api/providers` carries sibling maps for custom names, its probe `health` unchanged.

#### Scenario: Status row carries the result
- **WHEN** the `openai` row was tested and a client reads `GET /api/provider-auth/status`
- **THEN** the `openai` row SHALL carry `completion` with the outcome, model, latency and test time

#### Scenario: Older client sees no change
- **WHEN** a client that knows neither `completion` nor `testing` reads either endpoint
- **THEN** every existing field, including the probe `health` map, SHALL be unchanged

#### Scenario: Custom-endpoint save keeps credential-row results
- **WHEN** a custom endpoint is saved after the `anthropic` row was tested
- **THEN** the `anthropic` row's result SHALL still be returned

#### Scenario: A newer credential supersedes a running test
- **GIVEN** a test of `openai` is running with the old key
- **WHEN** a new `openai` key is saved before that test ends
- **THEN** a new test with the new key SHALL run
- **AND** the stored result SHALL come from that new test, never from the old one

#### Scenario: Testing mark always clears
- **WHEN** a test ends in any way, including `busy`, `pending` or an error
- **THEN** the row SHALL no longer be marked `testing`

#### Scenario: Removal clears the result
- **WHEN** a row's credential is removed or the user signs out
- **THEN** its result SHALL be dropped

#### Scenario: Base change invalidates copies
- **WHEN** the key of a provider with copies is changed or removed, or its override is saved
- **THEN** the results of all its copies SHALL be dropped

#### Scenario: Restart forgets results
- **WHEN** the server restarts
- **THEN** every row SHALL read as not tested until it is tested again

#### Scenario: Reply text is never kept
- **WHEN** a test passes and the model replied "OK"
- **THEN** neither the answer, the cache nor the dashboard's log line SHALL contain the reply text

#### Scenario: Test is logged without secrets
- **WHEN** a test finishes
- **THEN** the server SHALL log one line with the row, model, outcome and latency, without the key or the reply

### Requirement: Completion test calls are sent like a pi session's
Each completion test call SHALL carry a fresh per-attempt session id (`provider-test-<uuid>`) and pi's client identity (attribution `pi`, `https://pi.dev`, `cli-agent`), so the model runtime adds the same session-derived and attribution headers a pi session's call gets.

#### Scenario: OpenCode Go row
- **GIVEN** a Connected `opencode-go` API-key row whose key works in pi sessions
- **WHEN** the row is tested
- **THEN** the request SHALL carry an `x-opencode-session` header
- **AND** the test SHALL NOT fail with `MissingSessionID`

#### Scenario: A session id is never reused
- **WHEN** a row is tested twice
- **THEN** each call SHALL carry a different session id
