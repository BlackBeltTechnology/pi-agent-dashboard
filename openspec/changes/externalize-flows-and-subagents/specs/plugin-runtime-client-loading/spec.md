# Spec Delta

## MODIFIED Requirements

### Requirement: Only the trust endpoints write the trust list

The trust endpoints, and the re-pin that follows a dashboard-initiated update ("A dashboard-initiated update re-pins a trusted plugin"), SHALL be the only writers of `auth.trustedPlugins`. The re-pin SHALL go through the same trust writer and SHALL only replace the `clientSha256` of an entry that already has one. The generic `PUT /api/config` write SHALL ignore `auth.trustedPlugins` in its body and keep the stored value. A trust write SHALL change only `auth.trustedPlugins` and SHALL preserve every other `auth` key, including `capabilityRoutePlugins`. `PUT /api/config` handling of `auth.capabilityRoutePlugins` SHALL stay as it is today and SHALL NOT be widened.

#### Scenario: Remote config write cannot grant trust
- **WHEN** a paired remote device with an `operate` bearer sends `PUT /api/config` with `auth.trustedPlugins: [{ id: "ext", clientSha256: "<sha>" }]`
- **THEN** the stored `auth.trustedPlugins` SHALL be unchanged and `ext` SHALL NOT be admitted

#### Scenario: Trust write preserves the legacy list
- **WHEN** config holds `auth.capabilityRoutePlugins: ["wall"]` and a local operator trusts `ext`
- **THEN** the stored config SHALL hold both `capabilityRoutePlugins: ["wall"]` and the new `trustedPlugins` entry

#### Scenario: Re-pin is the only non-endpoint writer
- **WHEN** a dashboard-initiated update of a pinned plugin completes
- **THEN** only that entry's `clientSha256` SHALL change, every other `auth` key SHALL be preserved, and no entry SHALL be added

### Requirement: The client bundle entry module carries the claim functions

The `clientBundle` entry module SHALL export every static claim function the manifest names (`predicate`, `shouldRender`, `resultPending`, `expandWhenComplete`, `summary`, `labelComponent`), the component of every claim that names no `module`, and the export named by `i18nCatalog` when declared (an export name, not a file). A claim that names a `module` SHALL resolve that path inside the asset root, and its component SHALL stay lazily loaded.

#### Scenario: Lazy claim stays lazy at runtime
- **WHEN** a runtime plugin's claim names `module: "./dist/Board.js"` and `shouldRender: "isBoardSession"`
- **THEN** `isBoardSession` SHALL be read from the entry module at registration, and `Board.js` SHALL be fetched only when the claim first renders

#### Scenario: Catalog comes from the entry export
- **WHEN** a runtime plugin's manifest declares `i18nCatalog: "catalog"`
- **THEN** the shell SHALL register the entry module's `catalog` export, and the listing SHALL carry no i18n URL

#### Scenario: Completion predicate comes from the entry module
- **WHEN** a runtime plugin's tool-renderer claim names `expandWhenComplete: "opensOnResult"`
- **THEN** `opensOnResult` SHALL be read from the entry module at registration and set on the claim

#### Scenario: Summary comes from the entry export
- **WHEN** a runtime plugin's `tool-renderer` claim declares `summary: "agentSummary"`
- **THEN** the shell SHALL read `agentSummary` from the entry module at registration and use it for the collapsed row

### Requirement: Runtime bundles use the utilities-only CSS contract

Runtime plugin stylesheets SHALL contain Tailwind utilities only, without preflight or a theme redeclaration. They SHALL theme through the host's documented CSS custom properties. The SDK preset SHALL produce stylesheets in this form. The SDK preset SHALL emit those utilities inside the `plugin-utilities` cascade layer, and the host stylesheet SHALL declare `plugin-utilities` before its own layers, so a runtime plugin stylesheet SHALL NOT override a utility on a host element.

#### Scenario: Plugin styles follow the host theme
- **WHEN** the user switches the dashboard theme
- **THEN** a runtime plugin element styled with `bg-[var(--bg-surface)]` SHALL change with it

#### Scenario: Plugin stylesheet cannot hide a host element
- **GIVEN** a host element with `class="hidden md:flex"` and a pinned runtime plugin whose stylesheet also emits `.hidden`
- **WHEN** the viewport is at least the `md` breakpoint
- **THEN** the host element SHALL be displayed as `flex`

#### Scenario: Preset template is layered
- **WHEN** the SDK preset generates a plugin stylesheet
- **THEN** it SHALL import `tailwindcss/utilities.css` with `layer(plugin-utilities)` and SHALL emit no unlayered utility rule

## ADDED Requirements

### Requirement: A late-registered reducer slice re-folds loaded sessions

When the runtime loader registers a plugin whose entry module exports a `sessionEventReducer` or `toolRowFinalizers`, the shell SHALL re-fold every session it has already subscribed to through the chat-refresh path: drop the session's persisted replay entry, reset its in-memory state, and resubscribe with `lastSeq: 0`. A runtime plugin without a slice or finalizers SHALL trigger no re-fold.

#### Scenario: Cold load before the runtime slice arrives
- **GIVEN** a trusted, pinned runtime subagents plugin and a session whose replay ran before the plugin's entry module finished importing
- **WHEN** the plugin registers its reducer slice
- **THEN** the session SHALL be replayed from `lastSeq: 0` and its subagent state (steps, dock lane) SHALL match a build-time-bundled load

#### Scenario: Plugin without reducers does not refresh
- **WHEN** a runtime plugin with claims only registers
- **THEN** no session SHALL be reset or resubscribed

### Requirement: A plugin projects its custom entry body before display truncation

A plugin's client entry MAY export `customEntryProjectors: CustomEntryProjector[]` (`{ customType, project(content) }`, pure and synchronous; public type, host-only registration). For a custom message or custom entry whose `customType` an ENABLED plugin projects, the shell's reducer SHALL apply `project(raw)` BEFORE body extraction and display truncation, identically live and on replay. A projector that throws SHALL fall back to the raw content with one `console.warn` per plugin and custom type. The shell SHALL name no plugin entry type, and a plugin that exports only projectors SHALL count toward `reducerIds` (already-built rows rebuild).

#### Scenario: Large subagents run renders the run card
- **GIVEN** the subagents plugin is enabled and a `subagents:run` entry whose `details` holds a 300-line timeline
- **WHEN** the entry is reduced, live or on replay
- **THEN** the row body SHALL keep `status`, `result`, `id`, `agentId` and `run`, drop `details`, and render the run card, not the raw JSON dump

#### Scenario: Throwing projector falls back
- **GIVEN** a projector that throws for its custom type
- **WHEN** several entries of that type are reduced
- **THEN** each row SHALL use the generic body and exactly one warning SHALL be logged for that plugin and type

#### Scenario: Disabled plugin projects nothing
- **GIVEN** the subagents plugin is disabled
- **WHEN** a `subagents:run` entry is reduced
- **THEN** the row SHALL be the generic custom-entry body

#### Scenario: Projector-only plugin re-folds
- **WHEN** the runtime loader registers a plugin exporting only `customEntryProjectors`
- **THEN** its id SHALL be in `reducerIds`

### Requirement: A dashboard-initiated update re-pins a trusted plugin

When a genuinely local caller with package-write authority updates a client-pinned `pi-package` plugin through the dashboard's package operations, the server SHALL replace the pin with the updated bundle's hash on completion, keep its server trust, and log and broadcast it like any trust write. Any other update SHALL NOT re-pin.

#### Scenario: Dashboard update keeps a trusted plugin working
- **GIVEN** the subagents plugin is installed as a `pi-package`, its server is trusted and its client pinned
- **WHEN** a local operator updates the plugin package from the dashboard's package view
- **THEN** after the operation completes the plugin SHALL be admitted with the new hash, without a manual trust step

#### Scenario: Terminal update needs a re-pin
- **GIVEN** the same trusted plugin
- **WHEN** the plugin package is updated with `pi update` in a terminal
- **THEN** the next status read SHALL report `refusedReason: "pin-mismatch"` and the Plugins tab SHALL offer "Trust this version"

#### Scenario: Untrusted plugin is not pinned by an update
- **GIVEN** an installed plugin whose client was never pinned
- **WHEN** it is updated from the dashboard
- **THEN** no pin SHALL be written

#### Scenario: Remote caller update does not re-pin
- **WHEN** a paired remote device triggers the update of a trusted plugin
- **THEN** no pin SHALL be written and the plugin SHALL report `pin-mismatch` after the update
