# Spec Delta

## MODIFIED Requirements

### Requirement: Package providers route with a resolved registered key
A provider the server applied from the global package load SHALL count as credentialed, for model listing and for proxied requests, when its registered key resolves to a non-empty value under pi's config-value rules (`$NAME`, `${NAME}` or a literal) in the server's environment, or, for a native provider, when its own auth resolves. A stored `auth.json` credential SHALL take precedence; for a native provider the stored credential is handed to the provider's own resolution first, which decides how it is used. Headers the resolution returns SHALL be sent with the request. This is the package-provider exception to "Ambient environment keys do not change the listed catalogue", which keeps applying to every other provider. A command key is never registered (see `package-provider-loading`).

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

#### Scenario: Environment key authenticates a request
- **GIVEN** `acme-llm` registered `$ACME_API_KEY`, the variable is set, and `auth.json` has no `acme-llm` entry
- **WHEN** a client sends a proxied request for an `acme-llm/*` model
- **THEN** the upstream request SHALL carry the variable's value as its key and SHALL NOT fail with "No credentials"

#### Scenario: Stored credential wins over the environment
- **GIVEN** `acme-llm` registered `$ACME_API_KEY`, the variable is set, and `auth.json` holds an API key for `acme-llm`
- **WHEN** a client sends a proxied request for an `acme-llm/*` model
- **THEN** the upstream request SHALL carry the stored key

#### Scenario: Native provider resolves its own key
- **GIVEN** a native package provider `native-llm` whose auth resolves a key from its own configuration, and `auth.json` has no `native-llm` entry
- **WHEN** a client reads `/v1/models` and sends a request for a `native-llm/*` model
- **THEN** the models SHALL be listed and the request SHALL carry the key the provider resolved

#### Scenario: Built-in provider still ignores the ambient key
- **GIVEN** `auth.json` holds no credential for built-in `openai` and the server's environment exports `OPENAI_API_KEY`
- **WHEN** a client reads `/api/models`
- **THEN** no `openai/*` model SHALL be listed
