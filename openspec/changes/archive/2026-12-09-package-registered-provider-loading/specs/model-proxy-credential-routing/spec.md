# Spec Delta

## ADDED Requirements

### Requirement: Package providers route with a resolved registered key
A provider the server registered from the global package load SHALL count as having an `api_key` credential when the key it registered resolves to a non-empty value under pi's config-value rules (`$NAME`, `${NAME}` or a literal) in the server's environment. A stored `auth.json` credential for the provider SHALL take precedence. A key that is a command is never registered on the server (see `package-provider-loading`).

#### Scenario: Environment-keyed package provider is listed
- **GIVEN** a global package registered `acme-llm` with key `$ACME_API_KEY`, the variable is set in the server's environment, and `auth.json` has no `acme-llm` entry
- **WHEN** a client reads `/v1/models`
- **THEN** every `acme-llm/*` model SHALL be listed

#### Scenario: Braced reference resolves
- **GIVEN** the same package registered its key as `${ACME_API_KEY}` and the variable is set
- **WHEN** a client reads `/v1/models`
- **THEN** every `acme-llm/*` model SHALL be listed

#### Scenario: Unset variable excludes the provider
- **GIVEN** the package registered `$ACME_API_KEY` and the variable is not set in the server's environment
- **WHEN** a client reads `/v1/models`
- **THEN** no `acme-llm/*` model SHALL be listed
- **AND** the annotated listing SHALL report them as excluded for having no credential
