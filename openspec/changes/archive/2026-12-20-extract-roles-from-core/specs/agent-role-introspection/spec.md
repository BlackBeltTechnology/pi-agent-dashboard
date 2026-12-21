## MODIFIED Requirements

### Requirement: The endpoint is read-only

`GET /api/roles` SHALL NOT modify any stored state. Mutation of role assignments, presets and the active preset SHALL be offered only by the roles plugin's separate mutating routes under `/api/plugins/roles/`, which require the operate permission tier, write only the `roles`, `rolePresets` and `activePreset` keys, and never return credential material. `/api/roles` itself SHALL offer no mutating method.

The mutating routes SHALL:

- take every role and preset name only in the JSON request body, never as a URL path or query parameter;
- validate every role name and every preset name with the role-name validator, refusing an invalid name with no write;
- accept as a model value only a literal `provider/id[:level]` ref or the empty string, refusing an alias ref (for example `@fast`) with no write;
- refuse a request body larger than 64 KB with no write;
- apply one Roles tab Save as ONE atomic batch write (`{ preset?, set, remove? }`): either every change in the batch lands or none does;
- preserve the value of every other key in `providers.json` (deep-equal before and after the write);
- refuse the write with an error, leaving the file unchanged, when `providers.json` cannot be parsed, instead of rewriting it;
- write the file with mode `0600` through a tmp file that is fsynced before an atomic rename, then fsync the directory after the rename; the bridge store (`update_roles`, `roles:*` handlers) SHALL write the same way;
- be denylisted from MCP tools through the roles plugin manifest, so role writes stay a human action; `GET /api/roles` stays exposed as today.

#### Scenario: Reading does not mutate

- **GIVEN** a stored configuration with assignments and presets
- **WHEN** a client GETs `/api/roles` repeatedly
- **THEN** the stored configuration SHALL be byte-identical before and after
- **AND** each response SHALL be identical

#### Scenario: Mutating methods are not offered

- **WHEN** a client issues `POST`, `PUT`, `PATCH`, or `DELETE` to `/api/roles`
- **THEN** the request SHALL NOT alter role assignments, presets, or the active preset

#### Scenario: Mutating routes require operate and preserve other keys

- **GIVEN** a stored configuration that also holds provider credentials
- **WHEN** a caller below the operate tier calls a roles mutating route
- **THEN** the request SHALL be refused and the configuration SHALL be byte-identical
- **AND WHEN** an operate caller loads a preset
- **THEN** only `roles` and `activePreset` SHALL change, the value of every other key SHALL be deep-equal to its value before the write, the file mode SHALL be `0600`, and the response SHALL contain no credential material

#### Scenario: Writes are durable

- **WHEN** a roles mutating route or the bridge store writes `providers.json`
- **THEN** it SHALL fsync the mode-`0600` tmp file before renaming it onto `providers.json`
- **AND** it SHALL fsync the containing directory after the rename

#### Scenario: Other keys survive a batch write

- **GIVEN** `providers.json` holding `providers`, a custom top-level key and nested credential objects beside `roles`
- **WHEN** an operate caller submits a batch that sets one role and removes one custom role
- **THEN** after the write each key other than `roles`, `rolePresets` and `activePreset` SHALL be deep-equal to its value before the write

#### Scenario: Corrupt providers.json is refused

- **GIVEN** `providers.json` contains unparseable JSON
- **WHEN** an operate caller submits any roles mutating request
- **THEN** the route SHALL respond with an error and SHALL NOT write the file
- **AND** the file's bytes SHALL be unchanged (a byte-exact quarantine copy beside it is allowed), and no log line or response SHALL contain an excerpt of the file content

#### Scenario: Alias model value is rejected

- **WHEN** an operate caller submits a batch setting role `planning` to `@fast`
- **THEN** the route SHALL refuse it with a validation error and SHALL NOT write the file

#### Scenario: Invalid name is rejected

- **WHEN** an operate caller submits a role name or a preset name that the role-name validator rejects
- **THEN** the route SHALL refuse it with a validation error and SHALL NOT write the file

#### Scenario: Oversize body is rejected

- **WHEN** an operate caller sends a request body larger than 64 KB
- **THEN** the route SHALL refuse it and SHALL NOT write the file

#### Scenario: A failing batch writes nothing

- **GIVEN** a batch that sets two valid roles and one role to an invalid value
- **WHEN** an operate caller submits it
- **THEN** the route SHALL refuse it and none of the three changes SHALL be written

#### Scenario: Mutating routes are not MCP tools

- **WHEN** the MCP server plugin builds its tool list with the roles plugin enabled
- **THEN** no tool SHALL map to a roles mutating route
- **AND** `GET /api/roles` SHALL remain exposed as before
