## MODIFIED Requirements

### Requirement: Package providers are reported to clients with provenance
The server SHALL expose package providers to clients with: id, display name, origin (`package` with the package source; `session` with the folder), model ids and count, key source ("stored credential", "set by the package", "none", or the variables its key references, with the unset ones listed), endpoint base URL, API, warnings, whether `auth.json` holds a credential for it and of which type, and the load state. A global entry SHALL also list the auth methods with a login the runtime offers for it (kind `oauth` or `api_key`, and name); an `api_key` method SHALL say whether it collects a key and variables (`key`, pi's generic key login) or asks its own questions (`prompts`, a login the provider wrote). Every entry without a warning SHALL say whether it is set up: for a global entry, whether pi's auth check for the provider passes (a stored credential, or the variables its key needs set in the server's environment) and every variable its headers and model headers reference is set; for a session entry, whether the reporting session counts it configured. A global entry without a warning SHALL list its inputs: each variable its registration, as loaded, references as `$NAME` or `${NAME}` in the key, a provider header or a model header (models replaced by a model refresh are not inspected), with where it is referenced and whether it is set — the key's variable by the server's environment or a stored key, any other variable by the server's environment or the stored credential's `env`. An entry with a warning (`name_taken`, `command_value`, `rejected`) SHALL list no auth methods, no inputs and no set-up state. No literal key or header value SHALL be exposed.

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
- **THEN** the entry SHALL list the methods `oauth` named "Acme" and `api_key` named "API key" collecting a key

#### Scenario: OAuth-only provider has no API key method
- **GIVEN** a package registered `acme-llm` with an OAuth sign-in and no key
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL list only the `oauth` method

#### Scenario: Method without a login is not listed
- **GIVEN** a native package provider whose API-key auth has no login
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL NOT list an `api_key` method

#### Scenario: Native API-key login asks its own questions
- **GIVEN** a native package provider whose API-key auth has a login that prompts for a server URL and a key
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL list an `api_key` method that asks its own questions

#### Scenario: Session entry lists no methods
- **GIVEN** a live session in folder A reported provider `a-llm`
- **WHEN** a client reads the package provider list
- **THEN** the `a-llm` entry SHALL list no auth methods

#### Scenario: Unset provider is not set up
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY`, the variable is unset and `auth.json` has no `acme-llm` entry
- **WHEN** a client reads the package provider list
- **THEN** the `acme-llm` entry SHALL say it is not set up

#### Scenario: Stored key sets a provider up
- **GIVEN** `auth.json` holds an API key for `acme-llm`
- **WHEN** a client reads the package provider list
- **THEN** the `acme-llm` entry SHALL say it is set up

#### Scenario: Readiness follows a dashboard credential write
- **GIVEN** `acme-llm` is reported not set up
- **WHEN** a key is saved for `acme-llm` through the dashboard
- **THEN** the next list SHALL report `acme-llm` set up, without waiting for the next global load

#### Scenario: Host variable sets a provider up
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY` and `ACME_API_KEY` is set in the server's environment
- **WHEN** a client reads the package provider list
- **THEN** the `acme-llm` entry SHALL say it is set up

#### Scenario: Native check decides
- **GIVEN** a native package provider whose API-key check fails and whose OAuth holds no credential
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL say it is not set up

#### Scenario: Referenced variables are listed
- **GIVEN** a package registered `acme-llm` with key `$ACME_API_KEY`, header `X-Acme-Team: $ACME_TEAM`, model `acme-1` with header `X-Acme-Tier: ${ACME_TIER}`, and a literal header `X-Client: pi`
- **WHEN** a client reads the package provider list
- **THEN** the inputs SHALL be `ACME_API_KEY` (key), `ACME_TEAM` (header) and `ACME_TIER` (model header), each with whether it is set
- **AND** no input SHALL be listed for `X-Client`

#### Scenario: Escaped dollar is not a variable
- **GIVEN** a package registered a key `$$literal` and a header value `$!x`
- **WHEN** a client reads the package provider list
- **THEN** no input SHALL be listed for either value

#### Scenario: Unset header variable keeps a provider not set up
- **GIVEN** `acme-llm`'s key `$ACME_API_KEY` is set in the server's environment and its header references `$ACME_TEAM`, which is unset and not stored
- **WHEN** a client reads the package provider list
- **THEN** the `acme-llm` entry SHALL say it is not set up and mark `ACME_TEAM` unset

#### Scenario: Warning entry has no methods or inputs
- **GIVEN** a package registered `openai`, a built-in name, so its entry carries `name_taken`
- **WHEN** a client reads the package provider list
- **THEN** that entry SHALL list no auth methods and no inputs, and no set-up state

#### Scenario: Stored variable counts as set
- **GIVEN** `acme-llm` references `$ACME_TEAM` in a header and `auth.json` holds an `acme-llm` credential with `env.ACME_TEAM`
- **WHEN** a client reads the package provider list
- **THEN** the `ACME_TEAM` input SHALL be marked set

## ADDED Requirements

### Requirement: Dashboard-owned registrations are not package providers
A provider the dashboard registers into a session itself — a `providers.json` custom endpoint or a copy — SHALL NOT be listed as a package provider, whatever id it uses. In addition to the existing rules (built-in, `models.json`, `providers.json` and loader-owned ids are never session package providers), a report the session marks as registered by the dashboard (`custom`) SHALL be excluded even when the server does not know its id.

#### Scenario: Custom endpoint reported by a session
- **GIVEN** a session reports provider `vllm`, which the dashboard registered from `providers.json`
- **WHEN** a client reads the package provider list
- **THEN** no `vllm` entry SHALL be listed

#### Scenario: Copy reported by a session
- **GIVEN** a session reports provider `anthropic-work`, a copy the dashboard registered from `providers.json`
- **WHEN** a client reads the package provider list
- **THEN** no `anthropic-work` entry SHALL be listed

#### Scenario: A package provider with a dashboard-like name is still listed
- **GIVEN** a package registers provider `dashboard-llm` and the dashboard registers nothing under that id
- **WHEN** a client reads the package provider list
- **THEN** a `dashboard-llm` entry SHALL be listed
