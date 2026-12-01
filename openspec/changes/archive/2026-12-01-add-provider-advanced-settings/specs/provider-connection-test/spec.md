## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Probe sends the entry's block auth fields

`POST /api/providers/test` SHALL probe with the entry's `baseUrl` and `apiKey` plus the auth fields of its `block`: every `block.headers` entry is sent, and `block.authHeader: true` sends the key as `Authorization: Bearer`. A masked header value (`ENV_MASK_MARKER`) SHALL be restored from the saved entry by header name. A changed header value sent with the masked key `***` SHALL be refused as a changed Base URL is, with a message to re-enter the API key, and SHALL issue no upstream request. Header values SHALL NOT appear in the response or in logs. Copies (`copyOf`) are not probed.

#### Scenario: Block headers reach the probe

- **WHEN** `proxy` holds `block: { headers: { "X-Team": "t" }, authHeader: true }` and the user clicks Test
- **THEN** the probe request SHALL carry `X-Team: t` and `Authorization: Bearer <key>`

#### Scenario: Changed header with a masked key

- **WHEN** the user changes `X-Team` and clicks Test with the `***` key placeholder
- **THEN** the server SHALL refuse with the re-enter-the-key message and issue no upstream request
