# Spec Delta

## MODIFIED Requirements

### Requirement: Provider authentication section in Settings
The Settings panel SHALL include a provider section whose "Connected" list shows **only providers that hold a credential**, in one list. It SHALL NOT render the provider catalogue. Package providers (see `package-provider-loading`) SHALL NOT be listed in "Connected", whatever their credential; they are listed in the separate "From packages" section (see "Package providers have their own section"). Each row SHALL name the provider, carry a badge naming the credential's kind, show that kind's status, and offer that kind's actions:

| Badge | Row source | Status shown | Actions |
|---|---|---|---|
| Subscription | OAuth credential (`auth_code` / `device_code`) | relative expiry when known | Sign out |
| API key | stored api-key credential | masked key | Edit · Remove |
| Environment | `ambient`, or a credential whose source is the environment | the environment variable's name, or the ambient mechanism when no variable name is known | none (not removable from the dashboard) |
| Custom endpoint | a configured entry in `providers.json` | health pill | Test · Edit · Remove |

The kind SHALL be conveyed by the badge's text, not by colour alone.

A custom endpoint counts as configured when its stored key is non-empty AND is not an unresolved environment reference. An entry whose key is empty, or whose key is a `$NAME` reference to an environment variable that is not set, SHALL NOT be listed as configured; an entry whose `$NAME` reference resolves SHALL be listed, badged **Custom endpoint** (not Environment — the row is an endpoint the operator registered, and it keeps its Test / Edit / Remove actions).

Resolution SHALL be signalled by the server on the redacted provider payload (`apiKeyResolved`), because a `$NAME` reference is resolved in the **server's** environment and a browser client cannot evaluate it. A client SHALL use that signal when present, and SHALL fall back to its own conservative treatment of an unresolvable reference when it is absent (an older server).

When a provider has both a stored key and an ambient credential, the stored key takes precedence and the row renders as an API-key row.

A row SHALL be listed when its `configured` field is true. A client SHALL tolerate a server that does not send `configured` by falling back to `authenticated`, so an older server does not produce an empty list while credentials exist.

Only `ambient` or an environment-sourced credential SHALL earn the Environment badge. Other non-stored sources SHALL render as ordinary API-key rows, because they are neither environment variables nor necessarily un-removable.

When no provider holds a credential the section SHALL render an empty state offering the Add-provider control. An empty list SHALL NOT be rendered as an empty state when the api-key provider catalogue is unavailable — see "Catalogue-unavailable is distinguished from no-credentials".

#### Scenario: Render unauthenticated OAuth provider
- **WHEN** the Settings panel loads and `anthropic` reports `configured: false`
- **THEN** the section SHALL NOT render an Anthropic row
- **AND** Anthropic SHALL be offered in the Add-provider picker instead, unless the picker's cross-type suppression applies to it

#### Scenario: Configured providers only
- **WHEN** the status response holds 41 rows of which 6 report `configured: true`
- **THEN** the section SHALL render 6 rows
- **AND** SHALL NOT render a row, key input, or login button for the other 35

#### Scenario: Render authenticated OAuth provider
- **WHEN** `anthropic` is configured by an OAuth credential with an `expires` timestamp
- **THEN** its row SHALL carry a **Subscription** badge, the expiry as a relative time, and a Sign Out action

#### Scenario: Render API key provider with saved key
- **WHEN** `openrouter` is configured by a stored API key
- **THEN** its row SHALL carry an **API key** badge, a masked key, and Edit and Remove actions

#### Scenario: Render an Environment row
- **WHEN** `openai` is configured only by `OPENAI_API_KEY` in the environment
- **THEN** its row SHALL carry an **Environment** badge naming `OPENAI_API_KEY`
- **AND** SHALL NOT offer a Remove action

#### Scenario: Ambient credential without a known environment variable
- **WHEN** a provider is configured by an ambient credential chain and the status row carries no `envVar`
- **THEN** its row SHALL carry the **Environment** badge naming the ambient mechanism
- **AND** SHALL NOT render an empty variable name

#### Scenario: Stored key takes precedence over ambient
- **WHEN** a provider reports both a stored key and `ambient: true`
- **THEN** its row SHALL render as an API-key row showing the masked stored key

#### Scenario: Custom endpoint with an empty key is not listed
- **WHEN** `providers.json` holds an entry whose `apiKey` is empty
- **THEN** the section SHALL NOT list it as configured

#### Scenario: Custom endpoint with an unresolved environment reference is not listed
- **WHEN** an entry's key is `$SOME_VAR` and `SOME_VAR` is not set
- **THEN** the section SHALL NOT list it as configured

#### Scenario: Custom endpoint with a resolved environment reference is listed as a custom endpoint
- **WHEN** an entry's key is `$SOME_VAR` and `SOME_VAR` is set
- **THEN** the entry SHALL be listed with the **Custom endpoint** badge and its Test / Edit / Remove actions

#### Scenario: Resolution state is served, not inferred
- **WHEN** `providers.json` holds an entry whose key is a `$NAME` reference and a client reads `GET /api/providers`
- **THEN** the redacted entry SHALL carry that reference's resolution state, computed in the server's environment
- **AND** the client SHALL NOT be required to read an environment it cannot see
- **AND** a literal (non-`$NAME`) key SHALL NOT carry resolution state, because it is redacted rather than resolvable

#### Scenario: A non-environment, non-stored source is not badged Environment
- **WHEN** a provider's credential source is a runtime or models-json source
- **THEN** its row SHALL render as an API-key row, not as an Environment row

#### Scenario: Kind is readable without colour
- **WHEN** the rows render
- **THEN** each badge SHALL name its kind in text

#### Scenario: Old server without the configured field
- **WHEN** the status response rows carry `authenticated` but no `configured` field
- **THEN** the section SHALL list the rows reporting `authenticated: true`
- **AND** SHALL NOT render an empty list

#### Scenario: Empty state
- **WHEN** no provider holds a credential and the catalogue is available
- **THEN** the section SHALL render an empty state with the Add-provider control

#### Scenario: Environment-keyed package provider is not a Connected row
- **GIVEN** a package provider `acme-llm` whose key comes from `ACME_API_KEY`, which is set
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "Connected" SHALL NOT show an `acme-llm` Environment row

## ADDED Requirements

### Requirement: Package providers have their own section
The Providers page SHALL list package providers (origin `package` or `session`) in a "From packages" section below "Connected". Each row SHALL show the provider name, a model-count pill, and one meta line: for origin `package` the package source, key source and when the global load finished; for origin `session` the folder it was reported from. The section SHALL update when the server broadcasts `package_providers_changed`. See mock `2026-12-09-extension-providers` frame 1.

#### Scenario: Environment-keyed package provider
- **GIVEN** the global load registered `acme-llm` from `npm:@acme/pi-provider` with key `$ACME_API_KEY` and 12 models
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "From packages" SHALL show an `acme-llm` row with "12 models" and a meta line naming the package, `ACME_API_KEY` and the load time

#### Scenario: Provider reported by a folder's session
- **GIVEN** a live session in folder A reported provider `a-llm`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** "From packages" SHALL show an `a-llm` row whose meta line names folder A

### Requirement: The From packages section shows the load state
While the global load state is `loading`, the section SHALL say package providers are loading. When it is `failed`, or `ready` with failed, timed-out or skipped packages, the section SHALL list each such package with its reason, below the rows that did load.

#### Scenario: Load still running
- **WHEN** the user opens Settings ▸ Providers while the load state is `loading`
- **THEN** the "From packages" section SHALL say that package providers are loading

#### Scenario: One package failed
- **GIVEN** the load state is `ready` and package `npm:@other/pi-provider` failed with an error
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the section SHALL show the loaded rows and name `npm:@other/pi-provider` with its error

### Requirement: Package rows open read-only Details
A package row SHALL offer Details (not Edit). Details SHALL show, read-only, the model count, the package or folder it comes from, the endpoint, API, key source, when it was loaded, and every model with its context window and reasoning flag, and SHALL say the package owns them. It SHALL never show a literal key or header value. When `auth.json` holds a credential for the provider, Details SHALL also offer Sign out (OAuth) or Remove key (API key), with the existing confirmation. See mock frame 2.

#### Scenario: Details names the owner
- **WHEN** the user opens Details on the `acme-llm` row
- **THEN** the dialog SHALL state that `@acme/pi-provider` sets this provider and list all of its models, with no Save

#### Scenario: Stored credential can be removed
- **GIVEN** `auth.json` holds an OAuth credential for `acme-llm`
- **WHEN** the user opens Details on the `acme-llm` row
- **THEN** the dialog SHALL offer Sign out, which removes the stored credential after confirmation

### Requirement: A package provider without a key can be given one
When a package provider has no usable key (no resolved registered key and no `auth.json` credential), Details SHALL offer Add key, which stores an API key under the provider's name through the existing key route (`PUT /api/provider-auth/api-key`). When the package registered a sign-in (OAuth) method, Details SHALL say to sign in from a session with `/login <name>`; the dashboard SHALL NOT run a package's sign-in.

#### Scenario: Add a key to a keyless package provider
- **GIVEN** a package registered `acme-llm` without a key and `auth.json` has no `acme-llm` entry
- **WHEN** the user opens Details, chooses Add key and saves a key
- **THEN** the key SHALL be stored under `acme-llm` and the `acme-llm/*` models SHALL be listed by `/api/models`

#### Scenario: Package with a sign-in method
- **GIVEN** a package registered `acme-llm` with an OAuth sign-in and no credential is stored
- **WHEN** the user opens Details
- **THEN** it SHALL say to run `/login acme-llm` in a session and SHALL NOT offer a dashboard sign-in

### Requirement: Global package rows refresh their models
A row with origin `package` and no warning SHALL offer Refresh models, which requests a refresh of the global load. The row SHALL state the outcome the way other provider rows do: a refreshing pill while it runs; then the model-count pill with the new count and no further message; or a failed pill with the error inline while the previous models stay listed. Rows with origin `session` SHALL NOT offer Refresh models. See mock frames 3 and 4.

#### Scenario: Refresh adds models
- **GIVEN** the package's backend now offers `model-x` and `model-y` in addition to its previous models
- **WHEN** the user activates Refresh models on the `acme-llm` row
- **THEN** the row SHALL show "Refreshing" and then its model-count pill SHALL show the new count, with no message naming the new models

#### Scenario: Refresh fails
- **GIVEN** the package now throws while loading because its backend answers 401
- **WHEN** the user activates Refresh models
- **THEN** the row SHALL show the error inline and keep its previous model count

### Requirement: Package row warnings
When the server reports a package provider with `name_taken`, its row SHALL say which provider owns the name (built-in, `models.json`, saved endpoint or another package), that the dashboard keeps using the owner, and SHALL point to the owner's row when it is in "Connected". When it reports `command_value`, the row SHALL say the dashboard does not run commands for package providers, so sessions can use the provider but the dashboard cannot. See mock frame 7.

#### Scenario: Name taken by a saved endpoint
- **GIVEN** the server reports package provider `acme-llm` with `name_taken` by a saved endpoint `acme-llm`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the package row SHALL carry a warning naming the saved endpoint and stating that the dashboard uses it

#### Scenario: Command key
- **GIVEN** the server reports package provider `acme-llm` with `command_value`
- **WHEN** the user opens Settings ▸ Providers
- **THEN** the package row SHALL say that sessions can use it but the dashboard does not run its key command

### Requirement: Package operation result names the providers it changed
When the client receives `package_providers_changed` covering a package operation it started, the operation's result SHALL say which providers the package added or removed, with their model counts, and offer "Open Providers". An operation whose run changed no provider SHALL NOT mention providers. See mock frame 5.

#### Scenario: Install adds a provider
- **WHEN** installing `@acme/pi-provider` completes and `package_providers_changed` for that operation names `acme-llm` added with 12 models
- **THEN** the result SHALL say the package added `acme-llm` with 12 models and offer "Open Providers"
