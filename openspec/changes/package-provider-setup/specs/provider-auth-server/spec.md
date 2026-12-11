## MODIFIED Requirements

### Requirement: Package sign-in stores credentials like /login
A completed package sign-in SHALL store the credential the login returned under the provider's id, through the dashboard's locked, backed-up `auth.json` writer that built-in sign-in uses, keeping a stored `env` of an API-key entry. Bridges SHALL then be notified and the provider's models and availability refreshed. A cancelled, aborted, timed-out or failed sign-in, one returning an empty API key from an API-key method pi built from the registration (`form: key`), or one whose provider is no longer applied by the same package, SHALL store nothing and report an error. An API-key method the provider wrote (`form: prompts`) MAY return a credential holding variables without a key.

#### Scenario: Completion stores the credential
- **GIVEN** a package sign-in for `acme-llm` that asks two text questions and one select
- **WHEN** a client answers all three through the flow input route
- **THEN** `auth.json` SHALL hold the credential the package's login returned under `acme-llm`
- **AND** bridges SHALL receive a credentials-updated notification

#### Scenario: Abort mid-flow stores nothing
- **GIVEN** a package sign-in waiting on its second prompt
- **WHEN** the flow is cancelled or the server aborts it
- **THEN** `auth.json` SHALL NOT change

#### Scenario: Provider removed during sign-in
- **GIVEN** a package sign-in for `acme-llm` is pending
- **WHEN** its package is removed (or another package takes the id) and the login then completes
- **THEN** `auth.json` SHALL NOT change and the flow SHALL report `status: "error"`

#### Scenario: Empty key refused
- **GIVEN** a package API-key sign-in whose login pi built from the registration (`form: key`)
- **WHEN** the user submits an empty key and the login returns it
- **THEN** `auth.json` SHALL NOT change and the flow SHALL report an error

#### Scenario: Native API-key login returns variables only
- **GIVEN** a native package provider whose API-key login (`form: prompts`) returns `{ type: "api_key", env: { REGION: "eu" } }`
- **WHEN** the sign-in completes
- **THEN** `auth.json` SHALL hold that credential under the provider's id

## ADDED Requirements

### Requirement: Package provider registration JSON
The server SHALL expose `GET /api/package-providers/:id/registration` returning, for a provider the global load applied, a read-only description of what its package registered. Only known fields SHALL be included: name, base URL, API, the key, `authHeader`, headers, the OAuth / auth methods (name, kind, whether each has a login), the function fields pi defines (`streamSimple`, `refreshModels`, `images`, `classifiers`, the OAuth `login`, `refreshToken`, `getApiKey`, `modifyModels`), and per model its id, name, type, API, input/output kinds, numeric limits, reasoning flag and headers. A key or header value SHALL be shown only when it is a single `$NAME` / `${NAME}` reference; every other value, including a template mixing a literal with a reference and a `!command`, SHALL be replaced by the dashboard's mask marker. A base URL SHALL be shown without credentials or query. Function fields SHALL be shown as the marker `"ƒ"`. Any other id SHALL get HTTP 404. The route SHALL be on the same tier as `GET /api/package-providers` and on the MCP denylist.

#### Scenario: Registration with references and literals
- **GIVEN** `acme-llm` registered key `$ACME_API_KEY`, headers `X-Acme-Team: $ACME_TEAM` and `X-Client: pi`, an OAuth login and a `refreshModels`
- **WHEN** a client reads `/api/package-providers/acme-llm/registration`
- **THEN** the body SHALL hold `"apiKey": "$ACME_API_KEY"`, `"X-Acme-Team": "$ACME_TEAM"`, a masked `X-Client`, and `"ƒ"` for the login and `refreshModels`

#### Scenario: Literal and mixed values are masked
- **GIVEN** a package registered `beta-llm` with key `sk-live-123`, header `Authorization: Bearer sk-x-$TEAM` and base URL `https://user:pw@api.beta.example/v1?key=abc`
- **WHEN** a client reads its registration
- **THEN** the body SHALL contain none of `sk-live-123`, `sk-x-`, `pw` or `abc`, SHALL hold the mask for the key and the header, and the base URL `https://api.beta.example/v1`

#### Scenario: Unknown fields are left out
- **GIVEN** a package registration carries a field the dashboard does not know, holding a string
- **WHEN** a client reads its registration
- **THEN** the field SHALL NOT be in the body

#### Scenario: Unknown or session provider
- **WHEN** a client reads the registration of an id that is not an applied global package provider (a built-in, a session-reported provider, a `name_taken` registration)
- **THEN** the server SHALL answer HTTP 404

### Requirement: Package provider credential write
The server SHALL expose `GET`, `PUT` and `DELETE /api/package-providers/:id/credential` for a provider the global load applied, gated like the package sign-in (the id applied by its package, stored under its own id, not a built-in or `name_taken` id), with the gate checked again after the last await before writing; any other id SHALL get HTTP 400 and nothing SHALL be written. `DELETE` SHALL remove the stored credential. `GET` SHALL return the stored credential's type, whether a key is stored (as the mask marker, never the key), and its variable names with every value masked; an OAuth credential SHALL return no token. `PUT` with `{ key?, env?: { set?, remove? } }` SHALL write through the locked, backed-up `auth.json` writer:
- for an API-key method pi builds from the registration (`form: key`), a result holding variables without a key SHALL be refused with `provider_auth.package_key_required`; this takes precedence over the OAuth rule below when the provider has both methods and nothing is stored;
- a variable named like the key's own variable SHALL be refused, because pi reads the key only from the stored key;
- a key or variable value equal to the mask marker SHALL keep the stored value;
- variables MAY be added to a stored OAuth credential's `env`; with no stored credential an OAuth provider's variables SHALL be refused with `provider_auth.package_no_credential`;
- a `key` (a value or `null`) sent for a stored OAuth credential SHALL be refused with HTTP 409 and the existing credential-type-conflict code, naming the remove-first path;
- `env.remove` SHALL delete the named variables; `key: null` SHALL remove the key, subject to the first rule;
- variable names and values SHALL pass the same validation and limits as built-in provider variables; a reserved name SHALL be refused.

After a successful write or removal the server SHALL refresh the provider's availability without network access, within a bounded wait, before answering; notify bridges; and write an audit line naming the event, the provider and the request's actor fields, never a value. A failed write or removal SHALL answer with the same refusal body as "Credential removal reports a refusal to the client" (a code and a message), never a generic server error. The three verbs SHALL be on the tier of `PUT /api/provider-auth/api-key` and on the MCP denylist.

#### Scenario: Key and variables stored together
- **WHEN** a client puts key `k1` with `env.set = { ACME_TEAM: "a" }` for package provider `acme-llm`
- **THEN** `auth.json` SHALL hold `{ "type": "api_key", "key": "k1", "env": { "ACME_TEAM": "a" } }` under `acme-llm`
- **AND** the next package provider list SHALL report `acme-llm` set up

#### Scenario: Variables without a key are refused
- **GIVEN** `auth.json` has no `acme-llm` entry and `acme-llm`'s API-key method has `form: key`
- **WHEN** a client puts `env.set = { ACME_TEAM: "a" }` without a key
- **THEN** the server SHALL answer with `provider_auth.package_key_required` and `auth.json` SHALL NOT change

#### Scenario: Removing the key with variables kept is refused
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM` for `acme-llm`
- **WHEN** a client puts `key: null` keeping the variables
- **THEN** the server SHALL answer with `provider_auth.package_key_required` and `auth.json` SHALL NOT change

#### Scenario: Masked values are kept
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM = "a"` for `acme-llm`
- **WHEN** a client puts the mask marker as the key and `env.set = { ACME_TEAM: <mask>, ACME_TIER: "pro" }`
- **THEN** `auth.json` SHALL hold key `k1`, `ACME_TEAM = "a"` and `ACME_TIER = "pro"`

#### Scenario: Read never returns secrets
- **GIVEN** `auth.json` holds key `k1` and `env.ACME_TEAM = "a"` for `acme-llm`
- **WHEN** a client reads `/api/package-providers/acme-llm/credential`
- **THEN** the body SHALL contain neither `k1` nor `a`, and SHALL name `ACME_TEAM`

#### Scenario: Variables on an OAuth credential
- **GIVEN** `auth.json` holds an OAuth credential for `oauth-llm`, whose headers reference `$OAUTH_TEAM`
- **WHEN** a client puts `env.set = { OAUTH_TEAM: "t" }`
- **THEN** the OAuth credential SHALL keep its tokens and gain `env.OAUTH_TEAM = "t"`

#### Scenario: Native provider resolves its own credential
- **GIVEN** a native package provider whose API-key method asks its own questions (`form: prompts`)
- **WHEN** a client puts `env.set = { REGION: "eu" }` without a key
- **THEN** the write SHALL NOT be refused for the missing key

#### Scenario: Key over an OAuth credential is refused
- **GIVEN** `auth.json` holds an OAuth credential for `acme-llm`
- **WHEN** a client puts key `k1` for `acme-llm`
- **THEN** the server SHALL answer HTTP 409 naming the stored type and `auth.json` SHALL NOT change

#### Scenario: Removing a package credential
- **GIVEN** `auth.json` holds key `k1` for `acme-llm`
- **WHEN** a client deletes `/api/package-providers/acme-llm/credential`
- **THEN** `auth.json` SHALL hold no `acme-llm` entry and the next list SHALL report `acme-llm` not set up

#### Scenario: Package replaced during the write
- **GIVEN** a credential write for `acme-llm` is in progress
- **WHEN** another package takes the id before the write completes
- **THEN** `auth.json` SHALL NOT change and the server SHALL answer with an error

#### Scenario: Key variable refused as a variable
- **GIVEN** `acme-llm`'s key is `$ACME_API_KEY`
- **WHEN** a client puts `env.set = { ACME_API_KEY: "k" }`
- **THEN** the server SHALL refuse the write naming `ACME_API_KEY` and `auth.json` SHALL NOT change

#### Scenario: Backend down does not delay the answer
- **GIVEN** `acme-llm`'s base URL does not answer
- **WHEN** a client puts key `k1`
- **THEN** the server SHALL answer within the bounded wait with the credential stored

#### Scenario: Not an applied package provider
- **WHEN** a client puts a credential for `anthropic`, a session-reported provider, or a `name_taken` registration
- **THEN** the server SHALL answer HTTP 400 and `auth.json` SHALL NOT change

#### Scenario: Reserved variable name refused
- **WHEN** a client puts `env.set = { PI_CODING_AGENT_DIR: "/x" }` for `acme-llm`
- **THEN** the server SHALL refuse the write naming the variable and `auth.json` SHALL NOT change

### Requirement: Optional prompts are reported
When a login's text prompt is marked optional (`allowEmpty`), the flow status SHALL report the pending prompt as optional. The flow input route keeps accepting any string, an empty one included (unchanged); whether an empty answer may be sent is the client's decision from this flag. The flow status SHALL carry `messageKind` (`progress` or `info`) with its `message`, and a message SHALL be cleared when the login asks its next prompt. A client SHALL treat a message without `messageKind` as progress.

#### Scenario: Optional prompt answered empty
- **GIVEN** a package login asks `{ message: "Organisation", allowEmpty: true }`
- **WHEN** a client reads the flow status and posts an empty answer
- **THEN** the status SHALL mark the prompt optional and the login SHALL receive an empty string

#### Scenario: Progress message is marked and cleared
- **GIVEN** a login reports progress "Checking…" and then asks a prompt
- **WHEN** a client reads the flow status after each step
- **THEN** the first status SHALL carry message "Checking…" marked as progress, and the second SHALL carry no message

#### Scenario: Prompt without allowEmpty is not optional
- **GIVEN** a login asks `{ message: "Server address" }`
- **WHEN** a client reads the flow status
- **THEN** the pending prompt SHALL NOT be marked optional
