# Spec Delta

## MODIFIED Requirements

### Requirement: A feature SHALL be switched on and off as one unit

A feature's `state` SHALL be `on` when its plugin (if any) is enabled and none of its owned package entries is the all-empty filter form; `off` when its plugin (if any) is disabled and every owned package entry is the all-empty filter form; `partial` otherwise. The all-empty filter form is an object entry whose `extensions`, `skills`, `prompts` and `themes` are all `[]`; any other user filter counts as on.

`POST /api/addons/:featureId/toggle` with `{ enabled: false }` SHALL, as one operation serialised with every other write to the global settings file and with plugin-config writes, and wait for its turn in the server package queue (`package-operation-queue`) before taking those locks, so it waits behind a running install/update/remove instead of being refused:
1. compute the plugin dependency cascade; every feature owning a dependent plugin SHALL be turned off with it and listed in the response as `cascaded`;
2. for each owned pi package of the affected features that is not required by an enabled plugin outside the operation: if it is already in the all-empty filter form with a restore record, leave entry and record unchanged; otherwise record the exact previous entry and the filtered value in the dashboard's machine-local restore store, then rewrite its global `packages[]` entry in place into the all-empty filter form;
3. disable the affected dashboard plugins through the shared plugin-toggle function (a managed bridge follows its plugin through the existing bridge sync on server restart; the toggle does not write bridge entries);
4. leave on every owned pi package an enabled plugin outside the operation requires, listing it as `keptOn` with the requiring feature ids — the owning feature then reports `partial`;
5. report as `stillLoadedIn` every known directory whose `.pi/settings.json` lists one of the filtered packages, excluding entries with `autoload: false` and entries in the all-empty filter form, resolving local sources against that folder's `.pi` directory (read-only; unparseable files skipped).

Turning off a `pkg:` feature that has `requiredBy` SHALL filter the package without changing the requiring plugins; the response SHALL list them as `requiredBy`.

`{ enabled: true }` SHALL enable the plugin (with the existing dependency cascade, listing cascaded features), then for each owned package of the affected features, including cascaded features: when a record exists and the current entry equals the recorded filtered value, restore the recorded entry and delete the record; when a record exists and the current entry already equals the recorded original, delete the record and report it as restored; when a record exists and the entry differs from both, leave it unchanged, keep the record, and list it in `restoreSkipped` with reason `edited`; when no record exists and the entry is in the all-empty filter form, leave it unchanged and list it in `restoreSkipped` with reason `no-record` (the hub never rewrites a filter it did not write); otherwise leave it unchanged. Entry equality SHALL be JSON-value equality. Toggling a `partial` feature SHALL be treated as `{ enabled: false }` by the client.

Restore records whose settings path + identity no longer matches a global `packages[]` entry (package uninstalled, reset to its published variant, or moved scope) SHALL be deleted when the catalog is built or a toggle runs, so a later reinstall starts with no record.

When the global `packages[]` holds more than one entry with the same identity as an affected package, the server SHALL respond 409 `duplicate-entries` and write nothing (duplicates are resolved in the package health panel).

If the plugin step fails after entries were filtered, the entries SHALL be restored and records deleted before responding 500. If the restore step fails after plugins were enabled, those plugins SHALL be disabled again before responding 500. If a compensating write itself fails, the server SHALL keep the restore records, log the failure and respond 500 with `consistent: false`. The response SHALL report `restartRequired`, `cascaded`, `filtered`, `restored`, `keptOn`, `requiredBy`, `restoreSkipped` and `stillLoadedIn`. With 50 known directories a dry run SHALL answer within 500 ms at p95. A request with `dryRun: true` SHALL compute and return the same response fields plus a `confirmToken` (digest of the report) without writing any file. A non-dry-run request carrying a `confirmToken` SHALL recompute the report under the locks and, when the digest differs, respond 409 `stale-confirmation` with the fresh report and write nothing. The endpoint SHALL use the same network guard as the plugin toggle, SHALL return 404 for an unknown feature, 409 when the settings file is unparseable, 409 with blockers when enabling is blocked by a missing plugin dependency, and 400 for `core:*` features. Every non-dry-run toggle SHALL log one line naming the feature, cascaded features, plugins toggled, sources filtered or restored, sources kept on and folders still loading.

#### Scenario: Disable Goal
- **WHEN** the user turns off feature `plugin:goal`
- **THEN** plugin `goal` SHALL be disabled
- **AND** the `npm:@ricoyudog/pi-goal-hermes` entry SHALL become `{ "source": "npm:@ricoyudog/pi-goal-hermes", "extensions": [], "skills": [], "prompts": [], "themes": [] }` at the same array index
- **AND** the response SHALL report `restartRequired: true`

#### Scenario: Re-enable restores the exact previous entry
- **GIVEN** the entry was an object with `"skills": ["!skills/legacy"]` before it was turned off
- **WHEN** the feature is turned back on
- **THEN** the entry SHALL be JSON-value equal to the recorded original
- **AND** the restore record SHALL be removed

#### Scenario: Package another enabled plugin requires stays on
- **GIVEN** package `p` belongs to `plugin:a` and enabled plugin `b` lists `p` in `requires.piExtensions`
- **WHEN** the user turns off `plugin:a`
- **THEN** `p` SHALL keep loading
- **AND** the response SHALL list `p` in `keptOn` with `plugin:b`
- **AND** `plugin:a` SHALL report state `partial`

#### Scenario: Second off keeps the original record
- **GIVEN** the feature is off with a restore record holding the original entry
- **WHEN** an off toggle is posted again
- **THEN** the entry and the record SHALL be unchanged

#### Scenario: Dry run writes nothing
- **WHEN** a client posts `{ enabled: false, dryRun: true }` for `plugin:goal`
- **THEN** the response SHALL list the sources that would be filtered
- **AND** no settings, plugin config or restore file SHALL change

#### Scenario: Duplicate entries refuse the toggle
- **GIVEN** global `packages[]` holds `npm:x` and `npm:x@1`
- **WHEN** the user turns off the feature owning `x`
- **THEN** the server SHALL respond 409 `duplicate-entries` and write nothing

#### Scenario: Dependent feature cascades fully off
- **GIVEN** plugin `apple-tools` depends on plugin `mcp-client` and both features are on
- **WHEN** the user turns off `plugin:mcp-client`
- **THEN** both plugins SHALL be disabled and the pi packages of both features SHALL be filtered
- **AND** the response SHALL list `plugin:apple-tools` in `cascaded`

#### Scenario: Folder keeps loading the package
- **GIVEN** known directory `/repo` has `.pi/settings.json` listing `npm:@ricoyudog/pi-goal-hermes`
- **WHEN** the user turns off `plugin:goal`
- **THEN** the response SHALL list `/repo` under `stillLoadedIn` for that source
- **AND** `/repo/.pi/settings.json` SHALL NOT be written

#### Scenario: Hand-edited entry is not overwritten
- **GIVEN** the feature is off and the user edited the filtered entry by hand
- **WHEN** the feature is turned on
- **THEN** the entry SHALL stay as edited and be listed in `restoreSkipped`

#### Scenario: Enable restores cascaded features
- **GIVEN** `plugin:mcp-client` and `plugin:apple-tools` were turned off together
- **WHEN** the user turns on `plugin:apple-tools`
- **THEN** both plugins SHALL be enabled and both features' recorded entries restored

#### Scenario: Enable without a record
- **GIVEN** the entry is the all-empty filter form and no restore record exists
- **WHEN** the feature is turned on
- **THEN** the entry SHALL stay unchanged
- **AND** the response SHALL list it in `restoreSkipped` with reason `no-record`

#### Scenario: Leftover record after an interrupted enable
- **GIVEN** a restore record exists and the entry already equals its recorded original
- **WHEN** the feature is turned on
- **THEN** the record SHALL be deleted and the source reported as restored

#### Scenario: Stale confirmation
- **GIVEN** a dry run returned a `confirmToken` and a new plugin requiring the package was enabled afterwards
- **WHEN** the toggle is posted with that token
- **THEN** the server SHALL respond 409 `stale-confirmation` with the fresh report and write nothing

#### Scenario: Record removed after uninstall
- **GIVEN** a restore record exists for `npm:x` and `npm:x` was uninstalled
- **WHEN** the catalog is built
- **THEN** the record SHALL be deleted

#### Scenario: Plugin step fails during disable
- **WHEN** disabling the plugin fails after the package entry was filtered
- **THEN** the entry SHALL be restored, the record deleted, and the server SHALL respond 500

#### Scenario: Core cannot be toggled
- **WHEN** a client posts a toggle for `core:pi`
- **THEN** the server SHALL respond 400 and SHALL NOT write any file

#### Scenario: Unparseable settings
- **WHEN** `~/.pi/agent/settings.json` cannot be parsed
- **THEN** the server SHALL respond 409 and SHALL NOT disable the plugin

#### Scenario: Package operation running
- **WHEN** a package install is running and a non-dry-run toggle is posted
- **THEN** the toggle SHALL wait behind the install and run after it, with its response sent when it completes
- **AND** while it waits it SHALL hold no settings-file, plugin-config or add-on hub lock, so folder toggles and the catalog keep answering
- **AND** a dry run SHALL answer at once without waiting for the queue

### Requirement: The Add-ons page SHALL have Installed, Updates and Discover tabs

The Updates tab SHALL list every feature with an available update plus pi core, each with an Update action and a "What's new" link where a changelog exists, and one "Update all" that enqueues one job per updatable package part plus pi core in the server package queue; the package jobs reload sessions once when the queue drains, and pi core keeps its own runtime swap. The Discover tab, labelled "Browse", SHALL hold the Browse layout of `package-browse`: one pinned search over recommended and npm packages with type chips, compact recommended rows, popular npm packages and a folded install-from-source section. Tab labels SHALL show the installed feature count and the available update count. The selected tab SHALL be addressable by the `tab` URL query (`installed` | `updates` | `discover`) so it survives reload; an unknown value SHALL select Installed.

#### Scenario: Update all
- **GIVEN** three package parts (in two features) and pi core have updates
- **WHEN** the user clicks "Update all"
- **THEN** four jobs SHALL be queued in the server package queue and run in order
- **AND** the three package jobs SHALL cause one session reload when the queue drains, and the pi core update its own runtime swap

#### Scenario: Tab survives reload
- **WHEN** the user opens the Browse tab and reloads
- **THEN** the Browse tab SHALL be selected

#### Scenario: Unknown tab value
- **WHEN** the page opens with `?tab=bogus`
- **THEN** the Installed tab SHALL be selected

#### Scenario: Browse opens on search
- **WHEN** the user opens the Browse tab
- **THEN** the search box over recommended and npm packages is the first control under the tabs
