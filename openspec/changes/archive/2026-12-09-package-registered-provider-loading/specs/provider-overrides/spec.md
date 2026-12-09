# Spec Delta

## MODIFIED Requirements

### Requirement: Override routes are scoped to models.json providers
`GET` and `PUT /api/provider-overrides/:provider` SHALL accept a pi built-in provider id and a provider defined
only in `models.json`. An id that is a `providers.json` entry (custom endpoint or copy) SHALL answer 409
`provider_overrides.owned_by_providers_json`; its block is edited through `PATCH /api/providers/:name`. An id
that is neither a known runtime provider, nor an existing `models.json` block, nor a package provider (registered by
the global package load or reported by a session; see `package-provider-loading`) SHALL answer 404, and this check
SHALL NOT reject a package provider before its extension flag is read. For a provider whose models an extension sets, `GET` SHALL return `writable: false` with
`reason: "provider_overrides.set_by_extension"` and `PUT` SHALL answer 409 `provider_overrides.set_by_extension` and
write nothing. The server SHALL know such a provider from the `modelsSetByExtension: true` flag the bridge reports for
it in the `providers_list` catalogue (see `provider-auth-bridge` "Provider catalogue payload shape"), and from its own
global package load (see `package-provider-loading`). A provider that only a package defines SHALL be treated as
extension-set. While neither source has reported the provider, it SHALL be treated as not extension-set (the write
is allowed; pi applies an extension after `models.json`, so such a block has no effect and loses nothing). Both
routes SHALL be `operate` tier in `packages/shared/src/route-tiers.ts` and denylisted from the MCP tool manifest
(credential-adjacent, UI-only).

#### Scenario: Custom endpoint id is refused
- **WHEN** a client sends `PUT /api/provider-overrides/local-vllm` and `local-vllm` is a `providers.json` entry
- **THEN** the response SHALL be 409 `provider_overrides.owned_by_providers_json` and nothing written

#### Scenario: Unknown id
- **WHEN** a client sends `PUT /api/provider-overrides/no-such-provider`
- **THEN** the response SHALL be 404 and nothing written

#### Scenario: Provider defined only in models.json is editable
- **WHEN** `models.json` holds `providers.corp-llm` and pi has no built-in `corp-llm`
- **THEN** `GET /api/provider-overrides/corp-llm` SHALL return its block with `writable: true`

#### Scenario: Extension-set models are read-only
- **WHEN** an extension sets the models of `google` through `modifyModels`
- **THEN** the bridge's catalogue entry for `google` SHALL carry `modelsSetByExtension: true`
- **AND** the response SHALL carry `writable: false` with `reason: "provider_overrides.set_by_extension"`

#### Scenario: Write to extension-set models is refused
- **WHEN** the catalogue entry for `google` carries `modelsSetByExtension: true` and a client sends `PUT /api/provider-overrides/google`
- **THEN** the response SHALL be 409 `provider_overrides.set_by_extension` and `models.json` SHALL be byte-identical

#### Scenario: No catalogue reported yet
- **WHEN** no pi session has reported a catalogue entry for `google` and a client sends a valid `PUT /api/provider-overrides/google`
- **THEN** the write SHALL succeed with 200
- **AND** once a catalogue reports `modelsSetByExtension: true`, `GET` SHALL return `writable: false`

#### Scenario: Routes carry a tier and a manifest binding
- **WHEN** the route tier table and the manifest-completeness check are read
- **THEN** both override routes SHALL be `operate` tier and on the MCP denylist

#### Scenario: Package-only provider is read-only, not unknown
- **GIVEN** the global package load registered `acme-llm`, which is neither built in nor in `models.json`
- **WHEN** a client sends `GET /api/provider-overrides/acme-llm`
- **THEN** the response SHALL be 200 with `writable: false` and `reason: "provider_overrides.set_by_extension"`
- **AND** `PUT /api/provider-overrides/acme-llm` SHALL answer 409 `provider_overrides.set_by_extension` and write nothing

#### Scenario: Session-reported package provider is read-only
- **GIVEN** only a session reported `a-llm`, with `modelsSetByExtension: true`, and it is neither built in nor in `models.json`
- **WHEN** a client sends `GET /api/provider-overrides/a-llm`
- **THEN** the response SHALL be 200 with `writable: false` and `reason: "provider_overrides.set_by_extension"`
