## MODIFIED Requirements

### Requirement: The client bundle entry module carries the claim functions

The `clientBundle` entry module SHALL export every static claim function the manifest names (`predicate`, `shouldRender`, `resultPending`, `expandWhenComplete`, `labelComponent`), the component of every claim that names no `module`, and the export named by `i18nCatalog` when declared (an export name, not a file). A claim that names a `module` SHALL resolve that path inside the asset root, and its component SHALL stay lazily loaded.

#### Scenario: Lazy claim stays lazy at runtime
- **WHEN** a runtime plugin's claim names `module: "./dist/Board.js"` and `shouldRender: "isBoardSession"`
- **THEN** `isBoardSession` SHALL be read from the entry module at registration, and `Board.js` SHALL be fetched only when the claim first renders

#### Scenario: Catalog comes from the entry export
- **WHEN** a runtime plugin's manifest declares `i18nCatalog: "catalog"`
- **THEN** the shell SHALL register the entry module's `catalog` export, and the listing SHALL carry no i18n URL

#### Scenario: Completion predicate comes from the entry module
- **WHEN** a runtime plugin's tool-renderer claim names `expandWhenComplete: "opensOnResult"`
- **THEN** `opensOnResult` SHALL be read from the entry module at registration and set on the claim
