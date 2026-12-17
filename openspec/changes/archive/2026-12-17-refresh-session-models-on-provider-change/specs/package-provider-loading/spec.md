## ADDED Requirements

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
