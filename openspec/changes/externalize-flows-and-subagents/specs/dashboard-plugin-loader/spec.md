# Spec Delta

## MODIFIED Requirements

### Requirement: Server-side plugin discovery SHALL NOT depend on `process.cwd()`

The `discoverPlugins()` function SHALL discover plugin manifests from stable locations, independent of where the server process was launched.

The discovery mechanism SHALL look in these sources, in priority order:
1. The repo root determined by `import.meta.url` resolution from `dashboard-plugin-runtime/src/server/loader.ts`, when the runtime package is installed in a monorepo (`source: "workspace"`).
2. `~/.pi/dashboard/plugins/`, for user-installed plugins (`source: "installed"`).
3. Bundled plugins in the dashboard's own `resources/`, for a production install (`source: "bundled"`).
4. Package directories resolved from `~/.pi/agent/settings.json#packages[]` by the shared `listPiPackages({ scope: "user" })` resolver (`source: "pi-package"`). The resolver yields only entries whose install path exists; discovery adds no second resolution.

When the same plugin id appears in more than one source, the earliest source SHALL win, and only the winner SHALL be loaded. One exception keeps the two plugin halves from the same copy: when the served client build declares `bundledPluginIds` (`served-client-build-coherence`) and the id is in it, the copy the build was made from SHALL win: the `workspace` copy if one exists, otherwise the `bundled` (`resources/plugins`) copy if one exists; if neither exists, the earliest source wins. Whether a monorepo root resolves SHALL NOT decide this, because Electron's server bundle resolves one that holds only some plugins. When the served build declares no bundled ids, the plain priority order SHALL apply. Server and client SHALL use the same winner. Each losing copy SHALL be recorded on the winner's status as a `shadowed` entry `{ source, packageDir }` and logged at warn level naming both paths. A shadowed copy's server entry, bridge and client SHALL NOT be loaded.

Entries of source 4 SHALL be skipped silently when they resolve to a file or to a directory without a plugin manifest. A failure to read `settings.json` SHALL be logged at warn level and SHALL NOT abort discovery of the other sources.

#### Scenario: Dashboard installed via npm-global discovers plugins
- **GIVEN** dashboard is installed at `~/.pi-dashboard/node_modules/@blackbelt-technology/pi-dashboard-server/`
- **AND** the server is started with `pi-dashboard start` from any directory
- **WHEN** `discoverPlugins()` runs at server boot
- **THEN** plugin discovery SHALL find every installed plugin package (bundled in `resources/`, installed via `~/.pi/dashboard/plugins/`, or listed in `settings.json#packages[]`)
- **AND** `/api/health.plugins[]` SHALL list every discovered plugin with its loaded state and `source`
- **AND** each enabled, `hostApi`-admitted plugin's server entry SHALL be activated, ready to broadcast intents, except a `pi-package` entry without a server-trust grant ("`pi-package` server entries require operator trust")

#### Scenario: Installed copy of a bundled id is shadowed on an npm-global host
- **WHEN** an npm-global host serves a build whose `bundledPluginIds` contains `goal`, and `goal` exists both under `resources/plugins` and under `~/.pi/dashboard/plugins` at another version
- **THEN** the `resources/plugins` copy SHALL win with `source: "bundled"`, its server entry SHALL be loaded, and the `~/.pi/dashboard/plugins` copy SHALL appear in `shadowed` with `source: "installed"`

#### Scenario: Electron winner is chosen by existing copy
- **WHEN** an Electron host resolves a monorepo root at its server bundle, the served build declares `goal` and `mcp-client`, `goal` exists only under `resources/plugins`, and `mcp-client` exists under the bundle's `packages/`
- **THEN** `goal` SHALL win with `source: "bundled"` and `mcp-client` with `source: "workspace"`

#### Scenario: npm-global host has no build copy
- **WHEN** an npm-global host (no `resources/plugins`) serves a build declaring `goal`, and `goal` exists only under `~/.pi/dashboard/plugins`
- **THEN** that copy SHALL win by plain priority with `source: "installed"`, even at another version

#### Scenario: Undeclared build keeps the plain priority order
- **WHEN** the served build has no `bundledPluginIds` and `goal` exists under both `~/.pi/dashboard/plugins` and `resources/plugins`
- **THEN** the `~/.pi/dashboard/plugins` copy SHALL win, as before this change

#### Scenario: pi-installed plugin is discovered
- **WHEN** `~/.pi/agent/settings.json#packages[]` contains `"npm:@acme/pi-dashboard-quota"`, it resolves to `~/.pi/agent/npm/node_modules/@acme/pi-dashboard-quota`, and that `package.json` declares `pi-dashboard-plugin`
- **THEN** discovery SHALL include the plugin with `source: "pi-package"` and that `packageDir`

#### Scenario: pi extension without a manifest is skipped
- **WHEN** a `packages[]` entry resolves to a package without a plugin manifest
- **THEN** discovery SHALL skip it without a log line

#### Scenario: Workspace copy shadows a pi-installed copy
- **WHEN** id `example` is declared both under `<repo>/packages/example-plugin` and by a `packages[]` entry at another version
- **THEN** exactly one status entry SHALL exist for `example`, with `source: "workspace"` and `shadowed: [{ source: "pi-package", packageDir: <path> }]`
- **AND** only the workspace copy's server entry SHALL be loaded

### Requirement: plugin_action dispatches by pluginId fan-out

The server's browser-gateway SHALL route a `plugin_action` message to the handler
registered by the plugin whose id matches `message.pluginId`, so multiple plugins
can service `plugin_action` concurrently without one shadowing another.

#### Scenario: Two plugins register plugin_action, both reachable

- **GIVEN** `kb-plugin` and `goal-plugin` each register a `plugin_action`
  handler
- **WHEN** a `plugin_action` with `pluginId:"kb"` arrives, then one with
  `pluginId:"goal"` arrives
- **THEN** each SHALL be delivered to its own plugin's handler, regardless of
  plugin load order

#### Scenario: Unknown pluginId errors, never silent-drops

- **WHEN** a `plugin_action` arrives with a `pluginId` that has no registered
  handler
- **THEN** the gateway SHALL surface a structured "no handler for pluginId" error
  to the sender and SHALL NOT silently discard the message

### Requirement: flows, kb, and automation expose working plugin_action handlers

`kb-plugin` and `automation-plugin` SHALL each register a production
`plugin_action` handler that dispatches to its existing server core. The flows
plugin, when installed from `pi-flows` and loaded, SHALL do the same.

#### Scenario: flows plugin_action runs a flow

- **WHEN** a `plugin_action` with `pluginId:"flows"`, `action:"flow.run"` and a
  valid payload arrives
- **THEN** the loaded flows plugin SHALL invoke its flow-run path (not a logging stub) and
  report the outcome

#### Scenario: kb and automation mutations reach their cores

- **WHEN** a `plugin_action` targets `kb` (e.g. reindex) or `automation` (e.g. run)
  with a valid payload
- **THEN** the respective plugin SHALL execute the operation through its existing
  server core and return a result

### Requirement: Plugin manifest format

A first-party plugin SHALL be a monorepo package with a `pi-dashboard-plugin` field in its `package.json` (or, alternatively, a `dashboard-plugin.json` adjacent to `package.json`). The manifest SHALL conform to the following schema:

```ts
interface PluginManifest {
  id: string;                    // kebab-case, globally unique
  displayName: string;
  priority?: number;             // default 1000; first-party uses 100
  client?: string;               // path to bundled client entry (relative to package root)
  server?: string;               // optional path to server entry
  bridge?: string;               // optional path to pi-extension entry
  configSchema?: string;         // optional path to JSON Schema for config
  eventGroups?: Array<{          // optional custom event groups (see plugin-manifest-registries)
    id: string; label: string; pattern: string; default: boolean;
  }>;
  claims: PluginClaim[];
}

interface PluginClaim {
  slot: SlotId;                  // must match a known slot id
  component?: string;            // exported component name from client entry (for React slots)
  command?: string;              // for "command-route" slot
  trigger?: string;              // for "anchored-popover" slot
  config?: Record<string, unknown>; // slot-specific config
  predicate?: string;            // optional name of an exported predicate function
                                 // — answers "does this claim apply to this target?"
                                 //   (filters claims at registry level)
  shouldRender?: string;         // optional name of an exported sync function
                                 // — answers "will this claim's component produce
                                 //   visible output for this target?"
                                 //   Used by useSlotHasClaimsForSession (and
                                 //   sibling helpers) to gate the wrapper subcard
                                 //   without speculative rendering.
  summary?: string;              // tool-renderer only: name of an exported sync
                                 //   function (args) => string for the collapsed row
  icon?: string;                 // tool-renderer only: MDI path data for the collapsed row
  displayCategory?: "read" | "bash" | "edit" | "agent" | "generic";
                                 // tool-renderer only: toolCalls display-pref category
}
```

The `predicate` and `shouldRender` fields differ in intent:

- `predicate(props): boolean` filters claims at the registry level. Use it when the claim is structurally inapplicable to a target (e.g. wrong cwd, wrong source). A claim that fails its predicate is removed from the slot's claim list entirely and never mounted.
- `shouldRender(props): boolean` runs alongside `predicate` but at the wrapper-gate layer. Use it when the claim's component conditionally returns `null` based on dynamic state (e.g. "extension not installed", "user not authenticated"). A claim whose `shouldRender` returns `false` is NOT mounted inside the slot, AND counts as absent for the purposes of `useSlotHasClaimsForSession` (so the wrapper hides).

`predicate`, `shouldRender` and `summary` MUST be synchronous. Plugins requiring async state SHALL maintain a sync-readable cache and return a closed-by-default value while the cache is unpopulated. `summary`, `icon` and `displayCategory` SHALL be rejected on any claim whose slot is not `tool-renderer`.

#### Scenario: Manifest read from package.json

- **WHEN** the loader scans `packages/openspec-plugin/package.json`
- **THEN** it SHALL parse the `pi-dashboard-plugin` field and treat it as the manifest.

#### Scenario: Adjacent dashboard-plugin.json takes precedence

- **WHEN** both `package.json#pi-dashboard-plugin` and `dashboard-plugin.json` exist in the same package
- **THEN** the loader SHALL use `dashboard-plugin.json` and log a warning about the duplication.

#### Scenario: Invalid manifest is rejected at load time

- **WHEN** a manifest references an unknown slot id, missing required fields, or an unparseable schema
- **THEN** the loader SHALL log a fatal validation error naming the package and the violation, mark the plugin as failed, and continue loading other plugins.

#### Scenario: Manifest with shouldRender field is accepted

- **WHEN** a manifest contains a claim with `"shouldRender": "shouldRenderFlowBadge"`
- **AND** the named function is exported from the plugin's client entry
- **THEN** the loader SHALL resolve the string to the function reference and store it on the resolved `ClaimEntry.shouldRender`

#### Scenario: Manifest with shouldRender referencing missing export is rejected

- **WHEN** a manifest contains `"shouldRender": "nonExistent"` and no such export exists on the client entry
- **THEN** the loader SHALL log a validation error and mark the plugin as failed (same severity as missing `component` export)

#### Scenario: Summary field outside tool-renderer is rejected

- **WHEN** a `session-card-badge` claim declares `"summary": "agentSummary"`
- **THEN** manifest validation SHALL reject the claim and name the field

### Requirement: Tool-renderer claims own tool-row behaviour

A `tool-renderer` claim MAY declare `expandWhileRunning: boolean`, `resultPending` (the name of an exported sync predicate), `summary` (the name of an exported sync function), `icon` and `displayCategory`. The shell SHALL use these fields, not hard-coded tool names, for auto-expansion, pending-result detection, the collapsed summary and icon, and the display-preference category. With no matching claim the shell SHALL fall back to the built-in renderer, then `GenericToolRenderer`, and to the generic summary and the `generic` category.

#### Scenario: Agent rows without the plugin
- **WHEN** the subagents plugin is disabled and an `Agent` tool call is rendered
- **THEN** the row SHALL render with `GenericToolRenderer` and SHALL NOT auto-expand
- **AND** its collapsed summary SHALL be the generic summary

### Requirement: First-party monorepo plugins SHALL ship inside the Electron bundle

`bundle-server.mjs` SHALL copy every first-party plugin listed in `packages/server/package.json#piDashboard.bundledPlugins` (each a `pi-dashboard-plugin` package under `packages/`) into `<bundle>/resources/plugins/<id>/`, EXCEPT plugins whose manifest declares `fixture: true`. The runtime `findBundledPluginsDir()` SHALL locate the resulting directory at `~/.pi-dashboard/resources/plugins/` after extraction.

The bundled set SHALL include at minimum: `roles-plugin`. Fixture-only plugins (e.g. `demo-plugin`) SHALL be excluded. Plugins shipped by their producer packages (flows, subagents) SHALL NOT be bundled.

Every package in a bundled plugin's `dependencies` (first-party and third-party; `peerDependencies` and `optionalDependencies` excluded) SHALL be resolvable from `<bundle>/resources/plugins/<id>/` inside the bundle, so a bundled plugin's server entry never fails to load because a declared dependency is absent.

#### Scenario: Bundled plugins land under resources/plugins

- **WHEN** `npm run electron:bundle-server` completes
- **THEN** `packages/electron/resources/server/resources/plugins/` SHALL contain a subdirectory per bundled plugin id, each with a valid `package.json` carrying a `pi-dashboard-plugin` manifest.

#### Scenario: Fresh Electron install discovers bundled plugins

- **WHEN** a fresh `~/.pi-dashboard/` is populated from the bundle and the server starts
- **THEN** `discoverPlugins()` SHALL return at least the bundled set, AND `/api/plugins` SHALL list them with their manifest summaries.

#### Scenario: Bundled plugin third-party imports resolve

- **WHEN** a fresh Electron install starts the bundled server with `gmail-plugin` enabled
- **THEN** the plugin's server entry SHALL load without `Cannot find module 'oauth4webapi'`
- **AND** `/api/plugins` SHALL report `gmail` as loaded with no error

#### Scenario: Producer-shipped plugins are not bundled

- **WHEN** `npm run electron:bundle-server` completes after relocation
- **THEN** `resources/plugins/` SHALL contain neither `flows-plugin` nor `subagents-plugin`
