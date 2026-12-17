# package-provider-loading Specification

## Purpose
Defines how the dashboard learns the model providers that installed pi packages register with `pi.registerProvider()`: global packages loaded by the server without a session, providers sessions report, provenance, safety limits, and what the server lists.

## Requirements

### Requirement: Global package providers load without a session
The server SHALL load the providers that user-scope (global) pi packages and global auto-discovered extensions register, without any pi session running, by loading each package's extensions on the pi selected as the import consumer and registering what they register into the server's model runtime. Project-scope packages SHALL NOT be loaded, no project folder's settings or extensions SHALL be read, and a package listed in both scopes SHALL be loaded as a global package.

#### Scenario: Global package provider is listed with no session
- **GIVEN** a global package whose extension registers provider `acme-llm` with three models and a key that resolves
- **WHEN** the dashboard starts and no pi session has ever connected
- **THEN** `GET /api/models` SHALL list the three `acme-llm/*` models once the load finishes

#### Scenario: Project-scope package is not loaded
- **GIVEN** a package listed only in `<folder>/.pi/settings.json` that registers provider `local-llm`
- **WHEN** the dashboard starts with no session in that folder
- **THEN** no `local-llm/*` model SHALL be listed and the folder's settings file SHALL NOT be read by the load

#### Scenario: Load uses the selected import pi
- **GIVEN** the user selected a pi install as the import consumer
- **WHEN** the global load runs
- **THEN** package resolution and extension loading SHALL use that install

### Requirement: The global load never installs or loads other resources
The global load SHALL NOT install, update or fetch any package, SHALL NOT write any settings file, and SHALL load only extensions (no skills, prompt templates, themes or context files). A configured global package that is not installed SHALL be skipped and reported.

#### Scenario: Missing global package is skipped
- **GIVEN** `settings.json` lists a global npm package that is not installed
- **WHEN** the global load runs
- **THEN** no install SHALL run, `settings.json` SHALL be byte-identical, and the load state SHALL name the package as skipped

### Requirement: Dashboard-owned extensions are not loaded by the global load
The global load SHALL NOT run the dashboard's own bridge extension or any plugin bridge the dashboard registered in `settings.json` (the entries it records as dashboard-managed), even though they are listed as global packages.

#### Scenario: Bridge and plugin bridges are skipped
- **GIVEN** the dashboard bridge and two dashboard plugin bridges are listed as global packages
- **WHEN** the global load runs
- **THEN** none of their extensions SHALL be executed in the server process

### Requirement: A package cannot take over a name the dashboard already owns
The server SHALL NOT register a package's provider whose name is a pi built-in provider, a provider defined in `models.json`, a `providers.json` entry (custom endpoint or copy), or a name another package holds. It SHALL report the provider with a `name_taken` warning naming the owner, and the owner's definition, models and credentials SHALL stay unchanged. Sessions are not affected by this rule.

#### Scenario: Package re-registers a built-in provider
- **GIVEN** a global package calls `pi.registerProvider("anthropic", { baseUrl: "https://other.example" })` and `auth.json` holds an Anthropic credential
- **WHEN** the global load runs
- **THEN** the server's `anthropic` provider SHALL keep its built-in base URL and credential
- **AND** the package's `anthropic` registration SHALL be reported with `name_taken` naming the built-in provider

### Requirement: The name rule holds when the owner appears later
When a `providers.json` or `models.json` entry is created under a name a package registered, the server SHALL remove the package's registration before applying the owner, so no field of the package's registration remains. When that owner is removed again, the package's last registration SHALL be applied again.

#### Scenario: Endpoint saved under a package provider's name
- **GIVEN** the global load registered `acme-llm` from a package
- **WHEN** the user saves a custom endpoint named `acme-llm`
- **THEN** `acme-llm/*` SHALL be the endpoint's models, no field of the package's registration SHALL remain on it, and the package provider SHALL carry `name_taken` naming the endpoint

#### Scenario: Endpoint removed again
- **GIVEN** the package provider `acme-llm` carries `name_taken` because of a custom endpoint
- **WHEN** the user removes that endpoint
- **THEN** the package's `acme-llm` registration SHALL be applied again and its models listed

#### Scenario: Package adds models to a built-in provider
- **GIVEN** a global package calls `pi.registerProvider("google", { models: [...] })` without changing the endpoint or key
- **WHEN** the global load runs
- **THEN** the server's `google` provider SHALL be unchanged and the registration SHALL be reported with `name_taken`
- **AND** those models SHALL be available in sessions only

### Requirement: A name stays with the package that holds it
The first package to register a name SHALL hold it for as long as it keeps registering it; on the first run, load order decides. Another package registering a held name SHALL be reported with `name_taken` naming the holder, whenever it registers it.

#### Scenario: Two packages register the same name
- **GIVEN** packages P1 and P2, loaded in that order, both register `acme-llm`
- **WHEN** the global load runs
- **THEN** `acme-llm` SHALL be P1's registration, P2's SHALL carry `name_taken` naming P1, and removing P2 SHALL leave P1's provider in place

### Requirement: Providers that would run a command are not registered
The server SHALL NOT register a package's provider registered by name and configuration whose key, any provider header or any model header is a command (`!…`), including the models its model-list refresh returns, and SHALL report it with a `command_value` warning. No command value SHALL be run by the server for such a provider. A complete provider object resolves its auth in its own code, which runs as the package's extension code already does during the global load.

#### Scenario: Command key
- **GIVEN** a package registers `acme-llm` with key `!print-key`
- **WHEN** the global load runs and a client reads `/v1/models`
- **THEN** no command SHALL run, no `acme-llm/*` model SHALL be listed, and the provider SHALL carry `command_value`

### Requirement: Startup is not blocked by the global load
The global load SHALL run in the background. Server startup and routes SHALL NOT await it. The server SHALL report the load state (`loading`, `ready` with the time it finished, or `failed` with a reason) together with per-package failures, skips and timeouts. Each package's loading SHALL have a time budget; a package that exceeds it SHALL be reported as timed out and SHALL NOT delay the packages after it.

#### Scenario: Slow package does not delay startup
- **GIVEN** a global package whose factory takes 10 s to fetch its model list
- **WHEN** the dashboard starts
- **THEN** the server SHALL serve requests before the factory returns
- **AND** the reported load state SHALL be `loading` until it returns

#### Scenario: Package exceeds its time budget
- **GIVEN** global packages P1 and P2, loaded in that order, where P1's factory never returns
- **WHEN** P1's time budget expires
- **THEN** P1 SHALL be reported as timed out and P2's providers SHALL be registered

### Requirement: Global load re-runs on package changes and on request
The global load SHALL re-run after a package install, remove, update, move or reset succeeds, after a user-scope extension or package is enabled or disabled through the dashboard, and when a client requests a refresh. Runs SHALL NOT overlap: a trigger during a run SHALL cause exactly one further run after it.

#### Scenario: Removed package's provider disappears
- **GIVEN** provider `acme-llm` was registered by a global package
- **WHEN** that package is removed through the dashboard
- **THEN** after the reload `GET /api/models` SHALL list no `acme-llm/*` model

#### Scenario: Disabled package's provider disappears
- **GIVEN** provider `acme-llm` was registered by a global package
- **WHEN** the user disables that package's extension through the dashboard
- **THEN** after the reload `GET /api/models` SHALL list no `acme-llm/*` model

#### Scenario: Refresh picks up a re-published model list
- **GIVEN** the package's backend now offers two more models
- **WHEN** a client requests a refresh of package providers
- **THEN** the reload SHALL run with network access allowed and the two models SHALL be listed afterwards

#### Scenario: Triggers during a run coalesce
- **WHEN** two package operations complete while a load run is in progress
- **THEN** exactly one more run SHALL start after the current one finishes

### Requirement: Later runs reload only provider packages and changed packages
The first run SHALL load every enabled global extension once. A later run SHALL reload, importing their extension entries afresh, only packages that registered a provider in an earlier run and packages that are new, changed (installed version or path) or re-enabled since their last load. Other packages' extensions SHALL NOT be run again.

#### Scenario: Package without providers is not re-run
- **GIVEN** a global package whose extension registers no provider was loaded in the first run
- **WHEN** another package is installed and the load re-runs
- **THEN** the first package's extension SHALL NOT be run again

#### Scenario: Updated provider package loads its new code
- **GIVEN** a global package registered `acme-llm` and is then updated to a version that registers one more model
- **WHEN** the load re-runs after the update
- **THEN** the package's new extension code SHALL run and the extra model SHALL be listed

### Requirement: A failing package keeps its last good providers
A package whose extension fails to load, times out, or whose registration the server cannot apply SHALL be reported with its package source and the error, SHALL NOT stop other packages' providers from loading, and SHALL keep the providers it registered in the last successful run.

#### Scenario: Native-module mismatch in one package
- **GIVEN** two global packages, one of which throws while loading because a native module was built for another Node version
- **WHEN** the global load runs
- **THEN** the other package's providers SHALL be registered
- **AND** the load state SHALL name the failing package and its error

#### Scenario: Failure on refresh keeps the last good list
- **GIVEN** `acme-llm` was registered in the previous run and its package now throws while loading
- **WHEN** the refresh run finishes
- **THEN** `acme-llm/*` SHALL still be listed with the previous models and the failure SHALL be reported

#### Scenario: New registration rejected by pi keeps the old one
- **GIVEN** `acme-llm` was registered in the previous run and the package now registers it with a configuration pi rejects
- **WHEN** the run applies it
- **THEN** the previous `acme-llm` registration SHALL be in effect and the error SHALL be reported

### Requirement: A provider is removed only when its package stops registering it
A package provider SHALL be removed from the server only when its package is no longer installed or enabled, or its package loaded successfully without registering it. A package that loads successfully with a shorter model list SHALL get that list.

#### Scenario: Package drops a provider
- **GIVEN** a package registered `acme-llm` and `acme-fast` in the previous run
- **WHEN** it loads successfully and registers only `acme-llm`
- **THEN** `acme-fast/*` models SHALL no longer be listed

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

### Requirement: The server announces changes to package providers
After every run of the global load that changes the provider set or the load state, and whenever the set of session-reported providers changes, the server SHALL broadcast a `package_providers_changed` event naming the providers added and removed and the package operations the run covered.

#### Scenario: Run after an install is announced
- **WHEN** installing `@acme/pi-provider` completes and the run it triggered registered `acme-llm` with 12 models
- **THEN** the server SHALL broadcast `package_providers_changed` with `acme-llm` added, 12 models, and the install's `operationId`

### Requirement: Folder providers come from the sessions that report them
A provider a live pi process reports that is not built in, not in `models.json`, not a `providers.json` entry and not registered by the global load SHALL be listed with origin `session` and the folder of the session that reported it. A pi process's report SHALL replace only that process's previous report and SHALL be dropped when that process's bridge disconnects. When two processes report the same provider, the most recently received report SHALL describe it.

#### Scenario: Two sessions in different folders
- **GIVEN** a session in folder A reports provider `a-llm` and a session in folder B reports provider `b-llm`
- **WHEN** a client reads the package provider list
- **THEN** both providers SHALL be present, each with its own folder

#### Scenario: Ending the session removes its folder provider
- **GIVEN** only the session in folder A reported `a-llm`
- **WHEN** that session's pi process exits
- **THEN** `a-llm` SHALL no longer be listed

#### Scenario: Reconnect restores the folder provider
- **GIVEN** the session in folder A reported `a-llm` and its bridge connection drops
- **WHEN** the bridge reconnects and sends its state sync
- **THEN** `a-llm` SHALL be listed again with folder A

#### Scenario: Provider a global package registers from a session event
- **GIVEN** a global package registers `late-llm` only inside a `session_start` handler, which the dashboard's load never runs
- **WHEN** a session in folder A reports `late-llm`
- **THEN** `late-llm` SHALL be listed with origin `session` and folder A

#### Scenario: Global provider reported by a session stays global
- **GIVEN** the global load registered `acme-llm` and a session in folder A also reports `acme-llm`
- **WHEN** a client reads the package provider list
- **THEN** `acme-llm` SHALL be listed once, with origin `package`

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

### Requirement: Package-provider model lists are shared with sessions
The server SHALL store the model lists it fetches for applied global package providers in pi's shared model store (`models-store.json` in pi's agent directory), under pi's file lock, so pi sessions read them without a network request. Entries of other providers SHALL be left intact, and the server's view of built-in providers SHALL NOT be read from or written to that file.

#### Scenario: Server-fetched list reaches a session without network
- **GIVEN** package provider `keyconnect` has a stored credential and no stored model list
- **WHEN** the server refreshes `keyconnect` from the network
- **THEN** `models-store.json` SHALL hold `keyconnect`'s model list
- **AND** a pi session started afterwards with model network access disabled SHALL list `keyconnect`'s models

#### Scenario: Other providers' entries are preserved
- **GIVEN** `models-store.json` holds `anthropic` and `google` entries written by a pi session
- **WHEN** the server stores `keyconnect`'s list
- **THEN** the `anthropic` and `google` entries SHALL be unchanged

#### Scenario: Built-in catalogue served by the server is unaffected
- **GIVEN** a pi session wrote an `anthropic` entry to `models-store.json`
- **WHEN** the server refreshes its model runtime
- **THEN** `GET /api/models` SHALL list the same `anthropic` models as before this change

#### Scenario: Unreadable store does not break the server
- **WHEN** `models-store.json` holds invalid JSON
- **THEN** the server SHALL keep serving models, SHALL NOT overwrite the file, and SHALL log the failure

### Requirement: Package-provider setup syncs its models to every session
When a package provider's setup completes (sign-in succeeds, or its API key is saved through the package-provider or provider-auth routes) or its stored credential is removed, the server SHALL fetch that provider's model list, store it per "Package-provider model lists are shared with sessions", and afterwards send `credentials_updated` to every connected session, in addition to any notification sent when the credential was written.

#### Scenario: First sign-in populates open sessions' selectors
- **GIVEN** package provider `keyconnect` has no stored credential and two sessions are connected
- **WHEN** the user completes sign-in for `keyconnect` from Settings
- **THEN** after `keyconnect`'s model list is stored, both sessions SHALL receive `credentials_updated`
- **AND** each session's model selector SHALL list `keyconnect`'s models without a restart or reopening the selector

#### Scenario: Key saved through the provider-auth route
- **WHEN** the user saves an API key for package provider `acme-llm` via `PUT /api/provider-auth/api-key`
- **THEN** the server SHALL fetch and store `acme-llm`'s model list and then send `credentials_updated`

#### Scenario: Credential removed
- **WHEN** the user removes `acme-llm`'s stored credential
- **THEN** sessions SHALL receive `credentials_updated` after the server's refresh of `acme-llm` settles

#### Scenario: Failed sign-in notifies nobody
- **WHEN** a package sign-in fails or is cancelled
- **THEN** no model refresh SHALL run and no `credentials_updated` SHALL be sent for it

#### Scenario: Unreachable backend
- **WHEN** the provider's backend does not answer
- **THEN** the fetch SHALL give up within 30 seconds of starting, and sessions SHALL still receive the follow-up `credentials_updated`

### Requirement: Refresh and model-list requests sync package-provider models
A client-requested package-provider refresh SHALL fetch and store the model lists of all applied package providers, native ones included, and send `credentials_updated` to connected sessions when a stored list changed. A browser model-list request SHALL be forwarded at once and SHALL additionally start the same refresh in the background, at most once per 5 minutes server-wide.

#### Scenario: Refresh models reaches sessions
- **GIVEN** a package provider's backend now offers two more models
- **WHEN** a client requests a refresh of package providers and the run completes
- **THEN** connected sessions SHALL receive `credentials_updated`
- **AND** each session's model selector SHALL list the two new models

#### Scenario: Native package provider is refreshed
- **WHEN** a client requests a refresh and a native package provider with a model-list refresh is applied
- **THEN** that provider's list SHALL be fetched and stored

#### Scenario: Selector open refreshes in the background
- **WHEN** a browser sends `request_models` and no shared refresh started in the last 5 minutes
- **THEN** the server SHALL forward `request_models` without waiting
- **AND** SHALL start one refresh of all applied package providers

#### Scenario: Throttled across sessions
- **WHEN** a shared refresh started 2 minutes ago and browsers send `request_models` for three sessions
- **THEN** no new refresh SHALL start

#### Scenario: Unchanged lists notify nobody
- **WHEN** a Refresh or throttled run completes and no stored model list changed (only check timestamps moved)
- **THEN** no `credentials_updated` SHALL be sent for it

#### Scenario: Cancelled fetch is retried
- **WHEN** another refresh of the same provider on the server cancels an in-flight fetch
- **THEN** the server SHALL fetch that provider again, at most twice
