# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
A completed package sign-in SHALL store the credential the login returned under the provider's id, through the dashboard's locked, backed-up `auth.json` writer that built-in sign-in uses, keeping a stored `env` of an API-key entry. Bridges SHALL then be notified and the provider's models refreshed. A cancelled, aborted, timed-out or failed sign-in, one returning an empty API key, or one whose provider is no longer applied by the same package, SHALL store nothing and report an error.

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
- **GIVEN** a package API-key sign-in
- **WHEN** the user submits an empty key and the login returns it
- **THEN** `auth.json` SHALL NOT change and the flow SHALL report an error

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
