# Spec Delta

## MODIFIED Requirements

### Requirement: Package providers are reported to clients with provenance
The server SHALL expose package providers to clients with: id, display name, origin (`package` with the package source; `session` with the folder), model ids and count, key source ("stored credential", "set by the package", "none", or the variables its key references, with the unset ones listed), endpoint base URL, API, warnings, whether `auth.json` holds a credential for it and of which type, and the load state. A global entry SHALL also list the auth methods with a login the runtime offers for it (kind `oauth` or `api_key`, and name). No literal key or header value SHALL be exposed.

#### Scenario: Global provider names its package
- **WHEN** a client reads the package provider list after the global load registered `acme-llm` from `npm:@acme/pi-provider` with key `$ACME_API_KEY`
- **THEN** the `acme-llm` entry SHALL carry origin `package` with source `npm:@acme/pi-provider` and key source `ACME_API_KEY`

#### Scenario: Literal key stays hidden
- **GIVEN** a package registered its provider with a literal key and a secret header
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL show key source "set by the package" and no header value

#### Scenario: Unset variable is marked
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and the variable is unset in the server's environment
- **WHEN** a client reads the package provider list
- **THEN** the key source SHALL name `ACME_API_KEY` and list it as unset

#### Scenario: Auth methods are listed
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and an OAuth sign-in named "Acme"
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL list the methods `oauth` named "Acme" and `api_key` named "API key"

#### Scenario: OAuth-only provider has no API key method
- **GIVEN** a package registered `acme-llm` with an OAuth sign-in and no key
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL list only the `oauth` method

#### Scenario: Method without a login is not listed
- **GIVEN** a native package provider whose API-key auth has no login
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL NOT list an `api_key` method

#### Scenario: Session entry lists no methods
- **GIVEN** a live session in folder A reported provider `a-llm`
- **WHEN** a client reads the package provider list
- **THEN** the `a-llm` entry SHALL list no auth methods

### Requirement: Registrations made after loading are applied
A provider a global package registers or unregisters after its extension finished loading (for example when a fetch it did not await completes), whether by name and configuration or as a complete provider object, SHALL be applied on the server under the same rules, until the next run of the global load replaces that package's loaded instance. Virtual models SHALL NOT be registered on the server and SHALL be reported as skipped; sessions still use them.

#### Scenario: Registration after the factory returned
- **GIVEN** a package that starts a fetch without awaiting it and registers `acme-llm` when the fetch completes
- **WHEN** the global load runs and the fetch completes afterwards
- **THEN** `acme-llm` SHALL be registered on the server and reported with origin `package`

#### Scenario: Native registration after the factory returned
- **GIVEN** a package that registers a complete provider `native-llm` after its factory returned
- **WHEN** the registration happens
- **THEN** `native-llm` SHALL be applied on the server without waiting for another load

### Requirement: Providers that would run a command are not registered
The server SHALL NOT register a package's provider registered by name and configuration whose key, any provider header or any model header is a command (`!…`), including the models its model-list refresh returns, and SHALL report it with a `command_value` warning. No command value SHALL be run by the server for such a provider. A complete provider object resolves its auth in its own code, which runs as the package's extension code already does during the global load.

#### Scenario: Command key
- **GIVEN** a package registers `acme-llm` with key `!print-key`
- **WHEN** the global load runs and a client reads `/v1/models`
- **THEN** no command SHALL run, no `acme-llm/*` model SHALL be listed, and the provider SHALL carry `command_value`

## ADDED Requirements

### Requirement: Native package providers are applied
A provider a global package registers as a complete provider object (`pi.registerProvider(provider)`) SHALL be applied on the server like a provider registered by name and configuration: same name-ownership, removal, failure and change-announcement rules; listed once with its models; reported with its display name, base URL and auth methods; kept out of the built-in sign-in registry and credential rows. 

#### Scenario: Native provider is listed and can sign in
- **GIVEN** a global package registers a complete provider `native-llm` with two models and an OAuth auth method
- **WHEN** the global load finishes
- **THEN** the package provider list SHALL include `native-llm` with origin `package` and the `oauth` method
- **AND** after a sign-in, `GET /api/models` SHALL list both `native-llm/*` models

#### Scenario: Native provider stays out of the built-in sign-in list
- **GIVEN** the native provider `native-llm` with an OAuth auth method is applied
- **WHEN** a client reads the OAuth provider list
- **THEN** `native-llm` SHALL NOT be in it

#### Scenario: Native provider cannot take a dashboard-owned name
- **GIVEN** the dashboard already owns provider name `anthropic`
- **WHEN** a global package registers a complete provider with id `anthropic`
- **THEN** the package provider SHALL NOT be applied and SHALL be reported with a warning, as for a provider registered by name

#### Scenario: Native provider removed with its package
- **GIVEN** the native provider `native-llm` is applied
- **WHEN** its package is uninstalled and the global load re-runs
- **THEN** `native-llm` SHALL be removed from the server

#### Scenario: Native provider reported by a session stays one global row
- **GIVEN** the native provider `native-llm` is applied and a live session running the same package reports `native-llm`
- **WHEN** a client reads the package provider list
- **THEN** `native-llm` SHALL be listed once, with origin `package`

#### Scenario: Native change is announced
- **WHEN** a package registers the native provider `native-llm` after loading
- **THEN** the server SHALL broadcast `package_providers_changed` naming `native-llm`

### Requirement: Native provider conflicts and compatibility
Within one package, a native registration SHALL win over a configuration one with the same id. A native provider object missing its auth, model list or stream functions SHALL be skipped with a `native_invalid` warning.

#### Scenario: Native wins within one package
- **GIVEN** one package registers `acme-llm` both by configuration and as a complete provider
- **WHEN** the global load applies it
- **THEN** the complete provider SHALL be the one applied

#### Scenario: Incomplete native provider is skipped
- **GIVEN** a global package registers a provider object with no `streamSimple` function
- **WHEN** the global load runs
- **THEN** it SHALL NOT be applied and SHALL be reported with `native_invalid`

#### Scenario: Virtual model stays skipped
- **WHEN** a global package registers a virtual model
- **THEN** it SHALL NOT be applied and SHALL be reported as skipped

### Requirement: A package cannot take an API-key twin name
A package provider id equal to the API-key twin name of a built-in OAuth provider (`<oauthId>-api`, for example `anthropic-api`) SHALL be treated as a name the dashboard owns: not applied, and reported with `name_taken`.

#### Scenario: Twin name refused
- **WHEN** a global package registers provider `anthropic-api`
- **THEN** it SHALL NOT be applied and SHALL be reported with `name_taken`
- **AND** no Details action SHALL act on the stored `anthropic` credential on its behalf

