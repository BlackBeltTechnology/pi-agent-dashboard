## MODIFIED Requirements

### Requirement: Production build is free of mechanical warnings

The production client build SHALL NOT print a CSS parse error, nor a `dynamic import will not move module into another chunk` line for `PdfPreview` or `known-servers-api`. Sources that Tailwind scans SHALL NOT contain placeholder tokens such as `bg-[var(...)]`. Built chunks SHALL NOT statically import each other in a cycle. `react-syntax-highlighter` SHALL share a chunk with `react-markdown`. The `@mdi/js` and oversized-chunk (>700 kB) warnings are out of scope.

#### Scenario: No CSS parse, circular-chunk, or targeted dynamic-import warnings

- **WHEN** the production build runs (`npm run build`)
- **THEN** stderr/stdout SHALL NOT contain `Unexpected token`
- **AND** SHALL NOT contain a `dynamic import will not move module into another chunk`
  line naming `PdfPreview.tsx` or `known-servers-api.ts`
- **AND** circular chunks SHALL be checked as in "Built chunks have no import cycle", because the bundler prints no warning for them

#### Scenario: Built chunks have no import cycle

- **WHEN** the static imports between the files in `packages/client/dist/assets/` are followed
- **THEN** no chunk SHALL reach itself
- **AND** a fixture with two chunks importing each other SHALL fail the check, naming both

#### Scenario: No placeholder utility tokens in scanned source

- **WHEN** `packages/client/src/lib/session/session-status-visuals.ts` and its
  `.AGENTS.md` sidecar are inspected
- **THEN** neither SHALL contain the literal token `bg-[var(...)]` or `text-[var(...)]`

## ADDED Requirements

### Requirement: The built client starts in a real browser

On every `ci.yml` run, CI SHALL load the built client in a real browser and fail when the page stays blank, throws an uncaught error, or cannot load a host module of the import map. Checks that only read the built files are not sufficient: a wrong chunk order passes them and still shows a blank page. In CI a missing browser SHALL fail the check, not skip it.

#### Scenario: Page renders without a server API

- **WHEN** the built client is served with every `/api` and `/ws` request answered by 404
- **THEN** the page SHALL render the dashboard shell
- **AND** no uncaught error SHALL occur

#### Scenario: Host modules load

- **WHEN** the page imports each `/host/<name>.js` module of the import map
- **THEN** every import SHALL succeed and expose at least one export

#### Scenario: Strict security policy with Trusted Types enforced

- **WHEN** the page is served with the strict Content Security Policy and Trusted Types in `enforce` mode, and a Monaco editor with JSON content is created
- **THEN** the editor SHALL render and its workers SHALL start
- **AND** the browser SHALL report no policy violation

#### Scenario: Broken chunk order is caught

- **WHEN** the check runs against a build whose entry throws while loading
- **THEN** it SHALL exit non-zero and print the browser's error message
