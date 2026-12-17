## MODIFIED Requirements

### Requirement: Return the enriched row shape

The system SHALL return each enriched row carrying the original raw fields plus the derived metadata fields, and SHALL leave the optional published-variant fields absent until a separate variant pass populates them.

#### Scenario: enriching a raw row
- **WHEN** a raw row is enriched
- **THEN** the result SHALL preserve `source`, `scope`, `filtered`, and `installedPath` from the raw row
- **AND** SHALL add `version`, `description`, `displayName`, `isRecommended`, and `isBundled`

#### Scenario: published-variant fields carried on the row shape
- **WHEN** an enriched row is produced
- **THEN** the row shape SHALL also be able to carry `publishedVariantSource` and `publishedVariantVersion`
- **AND** those fields SHALL be populated only by the published-variant pass, not by row enrichment

#### Scenario: enriching a list of rows
- **WHEN** a list of raw rows is enriched
- **THEN** each row SHALL be enriched independently using the runtime Electron resources path (or undefined in CLI mode)

#### Scenario: resources path defaults from the runtime
- **WHEN** enriching a list of rows without an explicit resources path argument
- **THEN** the resources path SHALL default to `process.resourcesPath` read at runtime (undefined in CLI mode)

#### Scenario: non-npm row carries its package.json name
- **WHEN** a raw row whose source is a local path or git URL is enriched
- **AND** `package.json` in its `installedPath` has a string `name`
- **THEN** the result SHALL carry `packageName` equal to that `name`

#### Scenario: packageName absent when unknown
- **WHEN** a raw row is enriched whose source is `npm:`, or whose `installedPath` has no readable `package.json` `name`
- **THEN** the result SHALL NOT carry `packageName`
