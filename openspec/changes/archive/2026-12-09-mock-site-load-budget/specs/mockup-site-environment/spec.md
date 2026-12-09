# Spec Delta

## MODIFIED Requirements

### Requirement: Mock options are not a build config
A project MAY provide a mock options file holding title, themes, an app setup module,
extra aliases, a load `budget` (`{ requests, ms }` per measured document, both keys required, positive integers; any
other shape SHALL fail the start with a named error), and the launcher and
app-config declaration. The options file SHALL NOT
carry build plugins. The project root SHALL be found without the options file (the
manifest declaration, then the mock roots, then the repository top level). The
generated build config SHALL be regenerated on every start inside the project's build
cache directory.

The site SHALL derive import aliases from the project itself, so mocks import what the
project's code imports without a hand-written list: the TypeScript path mappings of the
app's TypeScript config (following `extends` and `references`; catch-all `*` mappings
skipped; first existing target), and, for a workspace package, a subpath import that
normal resolution cannot resolve mapped to the file in the package's directory when
it exists. Options-file aliases SHALL win over the app build config's aliases;
TypeScript paths come after them; aliases other build plugins add SHALL be kept. The
derived aliases SHALL be logged on start.

#### Scenario: Missing options file
- **WHEN** the project has no mock options file
- **THEN** the site starts with the inherited build shape, derived aliases and default themes, and the decide CLI still finds the project root

#### Scenario: Load budget from options
- **WHEN** the options file sets `budget: { requests: 500, ms: 2000 }`
- **THEN** `mock-check` measures documents against 500 requests and 2,000 ms

#### Scenario: Invalid budget
- **WHEN** the options file sets `budget: { requests: "700" }`
- **THEN** the site and `mock-check` fail with an error naming `budget`

#### Scenario: Extra alias from options
- **WHEN** the options file adds an alias the app config lacks
- **THEN** mocks resolve it, and the app's own aliases still resolve

#### Scenario: TypeScript path alias
- **GIVEN** the app's TypeScript config maps `@ui/*` to `src/ui/*` and the build config has no such alias
- **WHEN** a mock imports `@ui/Button`
- **THEN** it resolves to `src/ui/Button`

#### Scenario: Workspace package source
- **GIVEN** a workspace package `@acme/widgets` in `packages/widgets` whose `exports` hide `src/`
- **WHEN** a mock imports `@acme/widgets/src/Card`
- **THEN** it resolves to `packages/widgets/src/Card`

#### Scenario: Exports keep resolving
- **GIVEN** a workspace package whose `exports` map `./types.js` to `./src/types.ts`
- **WHEN** a mock imports `<package>/types.js`
- **THEN** it resolves through `exports` to `src/types.ts`

#### Scenario: Bare package import untouched
- **WHEN** a mock imports `@acme/widgets`, and another workspace package is named `@acme/widgets-x`
- **THEN** `@acme/widgets` resolves through its package entry, and `@acme/widgets-x/a` is not rewritten into `packages/widgets`

#### Scenario: Catch-all TypeScript path skipped
- **GIVEN** the TypeScript config maps `*` to `./src/*`
- **WHEN** a mock imports `react`
- **THEN** it resolves to the installed package

#### Scenario: Paths in a referenced config
- **GIVEN** `tsconfig.json` only lists `references` to `tsconfig.app.json`, which holds the `paths`
- **WHEN** the site starts
- **THEN** the `paths` of `tsconfig.app.json` are derived

#### Scenario: Options alias wins
- **GIVEN** a derived alias, an app build config alias and an options-file alias with the same name
- **WHEN** a mock imports it
- **THEN** the options-file target is used

### Requirement: Edited and added mocks reach the page
Editing a `mock.tsx` of an open mock, or adding one with new imports, under `mockups/` or `openspec/changes/*/mockups/` SHALL show in an open page within 5 s without restarting the site. Edits to a closed (decided) mock show after `mock-decide reopen`.

#### Scenario: Edit
- **WHEN** a mock's `mock.tsx` under `openspec/changes/<c>/mockups/` is edited while its page is open
- **THEN** the page shows the edit within 5 s

#### Scenario: New mock with a new import
- **WHEN** a mock is added that imports a package no existing mock imports
- **THEN** the mock renders without a manual restart and without a blank page

#### Scenario: Edit of a closed mock
- **WHEN** an accepted mock's `mock.tsx` is edited
- **THEN** no page renders it until it is reopened
