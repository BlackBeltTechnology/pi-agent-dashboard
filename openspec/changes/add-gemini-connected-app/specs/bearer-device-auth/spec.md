# Spec Delta

## MODIFIED Requirements

### Requirement: Direct token issuance for a local operator
The server SHALL expose `POST /api/paired-devices` accepting `{ label, tier?, purpose? }` and
returning the standard response envelope `{ success: true, data: { device,
token } }` where `token` is the plaintext bearer, returned once and never
retrievable again. The route SHALL accept only an **operator** credential:
an authenticated dashboard login session (cookie), a valid `X-Pi-Local-Token`,
or a genuinely local (loopback, non-forwarded) caller in any authentication
mode. A paired-device bearer or a trusted-network address
alone SHALL NOT authorise minting. The route SHALL additionally refuse any
request whose `Host` header is not an admitted dashboard host, irrespective of
the global Host-admission gate mode. It SHALL NOT be a public pairing prefix.
The minted token SHALL be indistinguishable from a pairing-minted token to
every consumer (REST bearer branch, `/mcp` device caller resolution), except a
token minted with `purpose: "bridge"`, which follows "Bridge tokens issued on a
proven channel are TLS-only" and always has tier `operate`, and except a token
minted with `purpose: "voice"`, which always has tier `control` and follows
"Voice-purpose bearers are confined to the voice roads". `purpose` is either
absent, `"bridge"` or `"voice"`.

When `requireLocalProof` is in effect (the default: absent or `true`), the genuinely-local (loopback, non-forwarded) condition in this requirement is narrowed by the "Opt-in local proof for loopback trust" requirement of `trust-and-credential-boundaries`. Only with it explicitly `false` is this requirement unchanged; a scenario below that says `requireLocalProof` is disabled means it is explicitly `false`.

#### Scenario: Operator mints a token
- **WHEN** an operator-authenticated request on an admitted host posts `{ "label": "claude-code" }`
- **THEN** the server SHALL respond `200` with the plaintext token and a device view carrying `source: "manual"`
- **AND** a subsequent `GET /api/paired-devices` SHALL list the row without the token

#### Scenario: A paired device cannot clone itself
- **WHEN** a request authenticated only by a paired-device bearer posts to `/api/paired-devices`
- **THEN** the server SHALL respond `401`
- **AND** no registry row SHALL be created

#### Scenario: Trusted network alone cannot mint
- **WHEN** authentication is disabled and a request from a configured trusted network, but not loopback, posts to `/api/paired-devices` with no credential
- **THEN** the server SHALL respond `401`
- **AND** no registry row SHALL be created

#### Scenario: Local browser mints with authentication enabled
- **WHEN** `requireLocalProof` is disabled and authentication is enabled and a loopback, non-forwarded request with no cookie posts a valid label
- **THEN** the server SHALL respond `200` with a token

#### Scenario: Label is required
- **WHEN** the body omits `label`, or `label` is not a string, or is empty after trimming, or exceeds 64 bytes of UTF-8
- **THEN** the server SHALL respond `400`
- **AND** no registry row SHALL be created

#### Scenario: Unadmitted host cannot mint even when the global gate only reports
- **WHEN** the Host-admission gate is in `report` mode
- **AND** an otherwise-authorised request posts to `/api/paired-devices` with a `Host` header the dashboard does not admit
- **THEN** the server SHALL respond `403`
- **AND** no registry row SHALL be created

#### Scenario: Unauthenticated mint is refused
- **WHEN** a request that fails the auth / network-guard decision posts to `/api/paired-devices`
- **THEN** the server SHALL respond `401`
- **AND** no registry row SHALL be created

#### Scenario: Minted token reaches /mcp
- **WHEN** a client presents a manually minted token without the bridge or voice purpose as `Authorization: Bearer` on `POST /mcp`
- **THEN** the request SHALL authenticate as a device caller with no originating session

#### Scenario: Manual rows are visible and revocable in Settings
- **WHEN** the Paired Devices list renders a `source: "manual"` row
- **THEN** it SHALL be visually marked as manually issued
- **AND** its revoke action SHALL behave as for pairing rows

#### Scenario: Bridge purpose follows the TLS-only rule
- **WHEN** an operator-authenticated request posts `{ "label": "laptop", "purpose": "bridge" }` on the native TLS listener with no forwarding header
- **THEN** the server SHALL respond `200` with a token starting with `pi_tls_` and a device view with tier `operate`

#### Scenario: Bridge purpose refused off a proven channel
- **WHEN** the same body is posted on the main plaintext listener from a LAN address without a local credential proof
- **THEN** the server SHALL respond `403` with error `bridge_token_requires_https` and the native HTTPS address when one exists
- **AND** no registry row SHALL be created

#### Scenario: Bridge purpose with a lower tier rejected
- **WHEN** the body carries `"purpose": "bridge"` with `"tier": "observe"`
- **THEN** the server SHALL respond `400`
- **AND** no registry row SHALL be created

#### Scenario: Voice purpose mints a control token
- **WHEN** an operator-authenticated request on an admitted host posts `{ "label": "pixel-gemini", "purpose": "voice" }`
- **THEN** the server SHALL respond `200` with a plaintext token and a device view with tier `control` and purpose `voice`

#### Scenario: Voice purpose with another tier rejected
- **WHEN** the body carries `"purpose": "voice"` with `"tier": "operate"` or `"tier": "observe"`
- **THEN** the server SHALL respond `400`
- **AND** no registry row SHALL be created

#### Scenario: Unknown purpose rejected
- **WHEN** the body carries `purpose` with a value other than `bridge` or `voice`
- **THEN** the server SHALL respond `400`
- **AND** no registry row SHALL be created

### Requirement: Settings offers an MCP-client token flow
The Paired Devices settings section SHALL offer a "Create token for an MCP
client" action that collects a label, a tier (default `observe`) and a base
URL chosen from the dashboard's currently reachable URLs, calls the direct
issuance route, shows the plaintext token once, and renders a copyable client
configuration snippet targeting `/mcp` on the chosen base URL. The flow SHALL
also offer the purpose "Voice assistant (Gemini app)". It fixes the tier to
`control`, offers only `https` base URLs, mints with `purpose: "voice"`, and
replaces the MCP snippet with a QR code of the setup string
`pi-voice:<baseUrl>#<token>`, without a copy control, so the token is not put on
the desktop clipboard. It says the token can only read sessions and
questions, answer questions and send prompts.

#### Scenario: Snippet is copy-ready
- **WHEN** the operator completes the create-token flow with the MCP-client purpose
- **THEN** the UI SHALL show the token once with a copy control
- **AND** the UI SHALL show a `claude mcp add --transport http … /mcp --header "Authorization: Bearer <token>"` line using the same token and the chosen base URL

#### Scenario: Base URL choices reflect reachability
- **WHEN** the create-token flow opens
- **THEN** the base-URL choices SHALL be the dashboard's reachable URLs (loopback, LAN IPv4, configured public URLs, tunnel when active)
- **AND** the browser's own origin SHALL be preselected when it is among them (for the voice purpose: among the `https` choices)

#### Scenario: Tier is explained before minting
- **WHEN** the operator selects a tier
- **THEN** the UI SHALL show a one-line description of what that tier can do
- **AND** `operate` SHALL be marked as granting restart, package and process control

#### Scenario: Voice purpose fixes the tier
- **WHEN** the operator selects the voice purpose
- **THEN** the tier choice SHALL show `control` and SHALL NOT be editable

#### Scenario: Voice purpose result
- **WHEN** the operator completes the create-token flow with the voice purpose
- **THEN** the result SHALL show a QR code of `pi-voice:<baseUrl>#<token>`, with no copy control and no `/mcp` snippet

#### Scenario: Voice purpose needs https
- **WHEN** the operator selects the voice purpose and none of the reachable URLs is `https`
- **THEN** the flow SHALL NOT offer minting and SHALL say that voice access needs an `https` address (Tailscale or a tunnel)

#### Scenario: Token is not shown again
- **WHEN** the operator dismisses the create-token result
- **THEN** the plaintext token SHALL NOT be retrievable from the UI or any API

## ADDED Requirements

### Requirement: Voice-purpose bearers are confined to the voice roads
A request authenticated by a voice-purpose bearer SHALL be served only on the five voice roads (`GET /api/sessions`, `GET /api/questions`, `GET /api/questions/:id`, `POST /api/questions/:id/answer`, `POST /api/session/:id/prompt`), the device's own pairing and device-session roads, and operator-only roads, which refuse it themselves. Every other request, including `/mcp` and unmatched paths, SHALL get `403 purpose_not_allowed` before any handler runs.

#### Scenario: Allowed road served
- **WHEN** a voice bearer calls `POST /api/session/s1/prompt` with `{ "text": "run the tests" }`
- **THEN** the request SHALL be handled as for any `control` bearer

#### Scenario: Spawn refused
- **WHEN** a voice bearer calls `POST /api/session/spawn`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`
- **AND** no session SHALL be spawned

#### Scenario: File write refused
- **WHEN** a voice bearer calls `POST /api/file/write`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Read-only road outside the set refused
- **WHEN** a voice bearer calls `GET /api/paired-devices`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Non-API paths refused
- **WHEN** a voice bearer requests `GET /`, `GET /editor/x` or a plugin asset path
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Unmatched path refused, not 404
- **WHEN** a voice bearer requests `GET /api/does-not-exist`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Device self-check roads stay reachable
- **WHEN** a voice bearer calls `POST /api/pair/challenge`, `POST /api/pair/device-status`, `POST /api/pair/device-key` or `POST /api/device-session`
- **THEN** the request SHALL be answered as for any other device of its tier

#### Scenario: Health refused
- **WHEN** a voice bearer calls `GET /api/health`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Operator-only road keeps its own refusal
- **WHEN** a voice bearer from `127.0.0.1` calls `DELETE /api/paired-devices/abc`
- **THEN** the server SHALL respond `401` as for any paired-device bearer
- **AND** no device SHALL be revoked

#### Scenario: MCP refused
- **WHEN** a voice bearer posts a `tools/list` request to `/mcp`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed` and list no tools

#### Scenario: Cookie carries the confinement
- **WHEN** a voice bearer is exchanged at `POST /api/device-session` and the resulting device cookie is sent to `POST /api/session/spawn`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Refusal is logged
- **WHEN** a purpose refusal occurs
- **THEN** a log line SHALL record the device id, method, route pattern (or `unmatched`) and purpose `voice`, without the bearer

### Requirement: Voice confinement overrides network exemptions
The voice-road confinement SHALL apply irrespective of loopback, genuine-local, trusted-network and legacy trust-mode admission. These paths SHALL NOT widen what a voice-purpose bearer may reach.

#### Scenario: Trusted network grants no exemption
- **GIVEN** `trustedNetworks: ["100.64.0.0/10"]` and effective trust mode `"legacy"`
- **WHEN** a request from `100.83.251.119` bears a voice token and calls `POST /api/session/s1/abort`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Loopback grants no exemption
- **WHEN** a request from `127.0.0.1` bears a voice token and calls `POST /api/session/spawn`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

### Requirement: Voice answers are limited to single-answer questions
On `POST /api/questions/:id/answer`, a voice-purpose bearer SHALL be refused with `403 purpose_not_allowed` unless the question's type is `select`, `confirm` or `input`. Nothing SHALL be forwarded to the session.

#### Scenario: Batch answer refused
- **WHEN** a voice bearer answers a question of type `batch`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`
- **AND** the question SHALL stay open

#### Scenario: Confirm answer accepted
- **WHEN** a voice bearer answers a `confirm` question with `"true"`
- **THEN** the answer SHALL be handled as for any `control` bearer

### Requirement: Voice prompts carry plain text only
On `POST /api/session/:id/prompt`, a voice-purpose bearer's body SHALL carry only `text`. Requests with `images` or `delivery`, or with text whose first non-whitespace character is `!` or `/`, SHALL be refused with `403 purpose_not_allowed` before anything is forwarded to the session. Such text would run a shell command or a session command.

#### Scenario: Bash prefix refused
- **WHEN** a voice bearer posts `{ "text": "!rm -rf build" }`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`
- **AND** nothing SHALL be forwarded to the session

#### Scenario: Slash command after whitespace refused
- **WHEN** a voice bearer posts `{ "text": "  /quit" }`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Steer refused
- **WHEN** a voice bearer posts `{ "text": "stop", "delivery": "steer" }`
- **THEN** the server SHALL respond `403` with error `purpose_not_allowed`

#### Scenario: Plain prompt forwarded
- **WHEN** a voice bearer posts `{ "text": "run the tests" }`
- **THEN** the prompt SHALL be forwarded as a follow-up, as for any `control` bearer

### Requirement: Voice devices are identifiable and keep their purpose
A voice row SHALL persist `purpose: "voice"` as part of its device record, and `GET /api/paired-devices` SHALL include it. Revocation SHALL hold it with the record, and restore SHALL return it. Bridge rows are unchanged. The Paired Devices list SHALL mark voice rows with a "Voice" badge. Revoking and restoring a row SHALL keep its purpose.

#### Scenario: Voice badge shown
- **WHEN** the Paired Devices list renders a row minted with `purpose: "voice"`
- **THEN** the row SHALL show a "Voice" badge next to its tier

#### Scenario: Restore keeps the purpose
- **WHEN** a voice device is revoked and then restored
- **THEN** the restored row SHALL still have purpose `voice`, and its bearer SHALL still be confined to the voice roads
