## MODIFIED Requirements

### Requirement: Reading configuration

`GET /api/plugins/blackhole/config` SHALL return the parsed configuration, the resolved file path, and the set of keys present in the file that the plugin does not manage.

#### Scenario: Valid config returned

- **WHEN** the file contains valid JSON
- **THEN** the response SHALL include every managed key with its effective value
- **AND** SHALL report the count of unmanaged keys present in the file

#### Scenario: Values absent from the file report as defaults

- **WHEN** the file omits `observeAfterTokens`
- **THEN** the response SHALL report the built-in default `15000` for that key
- **AND** SHALL mark it as not user-set

#### Scenario: Absent sessionFallback reports the opt-in default

- **WHEN** the file omits `sessionFallback`
- **THEN** the response SHALL report `false` for that key, the default of pi-blackhole 0.5.17 and later
- **AND** SHALL mark it as not user-set
