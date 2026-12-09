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
The server SHALL NOT register a package's provider whose key, any provider header or any model header is a command (`!…`), including the models its model-list refresh returns, and SHALL report it with a `command_value` warning. No command SHALL run in the server for a package provider.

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
A provider a global package registers or unregisters after its extension finished loading (for example when a fetch it did not await completes) SHALL be applied on the server under the same rules, until the next run of the global load replaces that package's loaded instance. Native providers and virtual models SHALL NOT be registered on the server and SHALL be reported as skipped; sessions still use them.

#### Scenario: Registration after the factory returned
- **GIVEN** a package that starts a fetch without awaiting it and registers `acme-llm` when the fetch completes
- **WHEN** the global load runs and the fetch completes afterwards
- **THEN** `acme-llm` SHALL be registered on the server and reported with origin `package`

### Requirement: Package providers are reported to clients with provenance
The server SHALL expose package providers to clients with: id, display name, origin (`package` with the package source for the global load; `session` with the folder for providers a session reported), model ids and count, key source (the variables its key references, "stored credential", "set by the package" or "none"), endpoint base URL, API, warnings, whether `auth.json` holds a credential for it, and the load state. It SHALL never expose a literal key or header value.

#### Scenario: Global provider names its package
- **WHEN** a client reads the package provider list after the global load registered `acme-llm` from `npm:@acme/pi-provider` with key `$ACME_API_KEY`
- **THEN** the `acme-llm` entry SHALL carry origin `package` with source `npm:@acme/pi-provider` and key source `ACME_API_KEY`

#### Scenario: Literal key stays hidden
- **GIVEN** a package registered its provider with a literal key and a secret header
- **WHEN** a client reads the package provider list
- **THEN** the entry SHALL show key source "set by the package" and no header value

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
