# blackhole-plugin-settings Specification

## Purpose

This capability covers the **global configuration surface** for the third-party `pi-blackhole` extension: config-file discovery (`<agentDir>/pi-blackhole/pi-blackhole-config.json`, mirroring the extension's own `PI_CODING_AGENT_DIR` resolution), read/validate/write semantics over `GET`+`PUT /api/plugins/blackhole/config`, unknown- and annotation-key preservation via read-modify-write, fail-closed behaviour on unparseable input, the ordered per-worker model fallback-chain editing contract, self-gating on extension presence from pi's package registry, and the honesty rules on apply semantics and cross-process write races.

Out of scope: any per-session surface (the `session-card-memory` claim, the `content-view` drill-in, the compaction-proximity meter) — that belongs to `add-blackhole-session-pipeline`.

## Requirements

### Requirement: The plugin self-gates on extension presence

An unsatisfied `requires.piExtensions` does not deactivate a plugin or drop its claims, so the plugin SHALL gate its own visibility rather than relying on the host to withhold it. The extension SHALL count as installed when pi's installed-package registry contains `pi-blackhole` or `@blackbelt-technology/pi-dashboard-context-manager` (whose fork reads the same config file). The manifest SHALL still declare `requires.piExtensions: ["pi-blackhole"]` for the Packages-page install affordance.

#### Scenario: Extension present

- **WHEN** `pi-blackhole` is installed and the plugin is enabled
- **THEN** `/settings/plugins/blackhole` SHALL render the configuration form

#### Scenario: Context-manager fork present

- **WHEN** `pi-blackhole` is absent from pi's installed-package registry and `@blackbelt-technology/pi-dashboard-context-manager` is present
- **THEN** `/settings/plugins/blackhole` SHALL render the configuration form

#### Scenario: Extension absent

- **WHEN** neither `pi-blackhole` nor `@blackbelt-technology/pi-dashboard-context-manager` is present in pi's installed-package registry
- **THEN** `/settings/plugins/blackhole` SHALL render a not-installed state naming the install command `pi install npm:pi-blackhole`
- **AND** SHALL NOT render any configuration control
- **AND** the not-installed state SHALL be produced by the plugin's own component, not by the host declining to mount it

#### Scenario: Installed-ness comes from the package registry, not the filesystem

- **WHEN** the plugin determines whether the extension is installed
- **THEN** it SHALL consult pi's installed-package registry, the same source the host's requirement probes use
- **AND** SHALL NOT infer installation from the existence of blackhole's directory or config file, which the extension creates on first run and which therefore means "has run at least once"

#### Scenario: Installed but never run

- **WHEN** `pi-blackhole` is in the package registry but has never run, so no config file exists
- **THEN** the settings page SHALL render the configuration form populated with defaults
- **AND** SHALL NOT render the not-installed state

#### Scenario: Manifest declares the requirement for the install prompt

- **WHEN** the manifest is inspected
- **THEN** `requires.piExtensions` SHALL list `pi-blackhole`
- **AND** the plugin SHALL NOT depend on that declaration to hide any surface

#### Scenario: Plugin declares no dependency on the extension package

- **WHEN** the repo-lint test reads `packages/blackhole-plugin/package.json`
- **THEN** neither `dependencies` nor `peerDependencies` nor `devDependencies` SHALL contain `pi-blackhole`

### Requirement: Config file location and discovery

The server SHALL resolve the config file at `<agentDir>/pi-blackhole/pi-blackhole-config.json`, mirroring the extension's own agent-directory resolution: `PI_CODING_AGENT_DIR` when set, otherwise `~/.pi/agent`. The filename SHALL be a fixed constant, never derived from request input.

#### Scenario: Default location

- **WHEN** `PI_CODING_AGENT_DIR` is unset
- **THEN** the resolved path SHALL be `~/.pi/agent/pi-blackhole/pi-blackhole-config.json`

#### Scenario: Overridden agent directory

- **WHEN** `PI_CODING_AGENT_DIR` is set to `/tmp/alt`
- **THEN** the resolved path SHALL be `/tmp/alt/pi-blackhole/pi-blackhole-config.json`

#### Scenario: File absent

- **WHEN** the config file does not exist
- **THEN** `GET /api/plugins/blackhole/config` SHALL return the built-in defaults with a flag indicating the file is absent
- **AND** SHALL NOT create the file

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

### Requirement: Unparseable configuration fails closed

When the config file exists but cannot be parsed, the server SHALL report a parse error and SHALL NOT fall back to defaults, and the client SHALL NOT render an editable form.

#### Scenario: Malformed JSON on read

- **WHEN** the file contains a trailing comma
- **THEN** `GET /api/plugins/blackhole/config` SHALL return a parse-error result carrying the parser message
- **AND** SHALL NOT return a config object

#### Scenario: Write blocked while unparseable

- **WHEN** the file cannot be parsed
- **AND** a client issues `PUT /api/plugins/blackhole/config`
- **THEN** the server SHALL reject the request without writing to the file
- **AND** the file's bytes SHALL be unchanged

#### Scenario: No form is rendered on a parse error

- **WHEN** the client receives a parse-error result
- **THEN** the settings section SHALL render the error, the file path, and recovery actions
- **AND** SHALL NOT render any input, select, textarea, or toggle for a config key
- **AND** the save control SHALL be disabled

### Requirement: Writes preserve keys the plugin does not manage

`PUT /api/plugins/blackhole/config` SHALL perform a read-modify-write: it SHALL re-read the file, apply only managed keys from the request, and serialise the merged object.

#### Scenario: Annotation keys survive a save

- **WHEN** the file contains `_comment`, `_notes`, and `skipForProviders`
- **AND** a client saves a change to `compactAfterTokens`
- **THEN** the written file SHALL still contain `_comment`, `_notes`, and `skipForProviders` with their original values
- **AND** `compactAfterTokens` SHALL hold the new value

#### Scenario: Unknown key added by a newer extension survives

- **WHEN** the file contains a key absent from the plugin's descriptor map
- **AND** any save is performed
- **THEN** that key SHALL be present in the written file with its original value

#### Scenario: Key order is preserved

- **WHEN** a file whose keys are in a deliberate non-alphabetical order is saved
- **THEN** the written file SHALL list keys in their original relative order
- **AND** keys newly set by the save SHALL be appended rather than interleaved

#### Scenario: Concurrent external edit is not clobbered by stale form state

- **WHEN** the file is modified on disk after the client loaded it but before the request's own read
- **AND** a client saves a change to one key
- **THEN** only that key SHALL differ from the content observed at the request's read

> Note: this bounds staleness of the *client's* snapshot only. A write landing between the request's read and its write is outside this guarantee, per the requirement below on concurrent external writes.

### Requirement: Server-side validation is the security boundary

`PUT /api/plugins/blackhole/config` SHALL validate every submitted key against the plugin's field descriptors and reject the whole request on any violation, without partial application.

#### Scenario: Enum violation rejected

- **WHEN** a request sets `compaction` to `"sometimes"`
- **THEN** the server SHALL reject the request
- **AND** SHALL NOT write to the file

#### Scenario: Type violation rejected

- **WHEN** a request sets `observeAfterTokens` to `"lots"`
- **THEN** the server SHALL reject the request

#### Scenario: Bound violation rejected

- **WHEN** a request sets `dropperPressureThreshold` to `1.8`
- **THEN** the server SHALL reject the request, the accepted interval being `(0, 1]`

#### Scenario: Validation mirrors the extension's own coercion rules

- **WHEN** the descriptor bounds are compared against blackhole's config parser
- **THEN** token and turn counts SHALL accept integers strictly greater than `0`
- **AND** `cooldownHours` SHALL additionally accept `0`, meaning disabled
- **AND** `dropperPressureThreshold` SHALL reject `0` and accept `1`

#### Scenario: A value the extension would silently discard is rejected at the door

- **WHEN** a request carries a value blackhole's parser would coerce away, such as `observeAfterTokens` of `0`
- **THEN** the server SHALL reject the request rather than writing a value the extension will ignore in favour of its default

#### Scenario: Unknown key in the request is rejected

- **WHEN** a request contains a key absent from the descriptor map
- **THEN** the server SHALL reject the request rather than writing an arbitrary key

#### Scenario: Rejection is atomic

- **WHEN** a request contains one valid and one invalid key
- **THEN** neither key SHALL be written

### Requirement: Model fallback chains are editable as ordered lists

The settings section SHALL render `model`, `observerModel` + `observerFallbackModels`, `reflectorModel` + `reflectorFallbackModels`, and `dropperModel` + `dropperFallbackModels` as per-worker ordered chains, where list position determines resolution order. Entries SHALL be addable to any chain, and a chain entry's model SHALL be chosen from the dashboard's live model registry rather than typed.

#### Scenario: Chain order maps to array order

- **WHEN** the observer chain shows primary `A` then fallbacks `B`, `C`
- **THEN** `observerModel` SHALL be `A` and `observerFallbackModels` SHALL be `[B, C]` in that order

#### Scenario: Promoting a fallback to primary

- **WHEN** the user moves the first fallback above the primary
- **AND** saves
- **THEN** the former fallback SHALL be written as `observerModel`
- **AND** the former primary SHALL be written as the first entry of `observerFallbackModels`

#### Scenario: Reordering is operable from the keyboard

- **WHEN** a chain entry is focused
- **THEN** move-up, move-down, and remove SHALL each be reachable and activatable by keyboard alone
- **AND** each SHALL expose an accessible name identifying the model it acts on

#### Scenario: Boundary controls are disabled, not absent

- **WHEN** an entry is first in its chain
- **THEN** its move-up control SHALL be present and disabled

#### Scenario: A worker chain cannot be emptied

- **WHEN** a worker chain contains only its primary entry
- **THEN** that entry SHALL NOT offer a remove control
- **AND** the primary SHALL be changeable only by editing it or by promoting a fallback above it

#### Scenario: Adding an entry to a non-empty chain

- **WHEN** the user activates the chain's add control and picks a model from the registry
- **THEN** a new entry with that `provider` and `id` SHALL be appended as the last fallback
- **AND** the add control SHALL be reachable and activatable by keyboard alone with an accessible name identifying the worker
- **AND** dismissing the add control without picking SHALL leave the chain unchanged

#### Scenario: Adding an entry to an empty chain

- **WHEN** a worker chain has no entries in the loaded configuration
- **THEN** the chain SHALL render an empty state stating that the worker currently resolves to the base/session tail only
- **AND** the add control SHALL be present
- **AND** the first added entry SHALL be written as `<worker>Model` on save

#### Scenario: Model is chosen from the live registry

- **WHEN** a chain entry is expanded
- **THEN** its model SHALL be selectable through the shared dashboard model picker listing the registry's available models
- **AND** picking a model SHALL set both `provider` and `id` from the picked registry row, including when the row's `id` itself contains `/`
- **AND** picking a model SHALL clear the entry's `contextWindow`
- **AND** no free-text input for `provider` or `id` SHALL be offered
- **AND** the entry's picker SHALL expose an accessible name identifying the worker and the entry's position

#### Scenario: Thinking level uses the shared level picker

- **WHEN** a chain entry is expanded and its thinking override is enabled
- **THEN** its `thinking` SHALL be selectable through the shared thinking-level picker
- **AND** levels offered SHALL be limited to `off`, `minimal`, `low`, `medium`, `high`, `xhigh`
- **AND** when the registry reports the picked model as non-reasoning only `off` SHALL be offered
- **AND** disabling the thinking override SHALL write `thinking` as absent

#### Scenario: Inherited thinking is distinguishable from `off`

- **WHEN** a loaded entry has no `thinking` key
- **THEN** its thinking override SHALL render as disabled with the level picker not shown
- **AND** enabling the override SHALL stage `thinking` as `off` until another level is picked

#### Scenario: Picking a non-reasoning model drops an incompatible level

- **WHEN** an entry with `thinking` other than `off` is changed to a model the registry reports as non-reasoning
- **THEN** `thinking` SHALL be cleared
- **AND** a per-entry notice SHALL state that the level was dropped

#### Scenario: Per-model fields are editable

- **WHEN** a chain entry is expanded
- **THEN** `provider` and `id` SHALL be editable together through the model picker, `thinking` through the level picker, and `cooldownHours` and `contextWindow` as numbers
- **AND** an empty `contextWindow` SHALL be written as absent, meaning inherit from pi

#### Scenario: Entry not present in the registry is still shown

- **WHEN** a loaded entry's `provider/id` does not match any registry model
- **THEN** the entry SHALL still render with its stored `provider` and `id` and remain reorderable and removable
- **AND** the picker SHALL show the stored value as current without discarding it until the user picks another model

#### Scenario: Implicit tail is shown but not editable in place

- **WHEN** a worker chain is rendered
- **THEN** the resolution tail `base model → session model` SHALL be displayed
- **AND** SHALL NOT be presented as an entry of that worker's chain

#### Scenario: Session-model tail reflects `sessionFallback`

- **WHEN** `sessionFallback` is `false`
- **THEN** the session-model tail SHALL be rendered as excluded

### Requirement: Apply semantics are stated without asserting a guarantee

The settings section SHALL NOT tell the user a session restart is required. Whether a running session picks up the change is a property of the pinned `pi-blackhole` version, not something the dashboard controls or can guarantee.

#### Scenario: Restart is not demanded

- **WHEN** the configuration form renders in a non-error state
- **THEN** it SHALL NOT state that a session restart is required

#### Scenario: Immediate apply is attributed, not guaranteed

- **WHEN** the form describes when changes take effect
- **THEN** the statement SHALL be attributed to the extension's own reload behaviour
- **AND** SHALL NOT be phrased as a guarantee made by the dashboard

### Requirement: Concurrent external writes are narrowed, not claimed to be prevented

Blackhole writes the same config file, and no cross-process lock exists. The server SHALL narrow the write window and SHALL NOT present the result as exclusive access.

#### Scenario: Re-read happens immediately before the write

- **WHEN** a save is performed
- **THEN** the merge SHALL use content read within the same request, not content from the client's load

#### Scenario: The write is atomic from a reader's perspective

- **WHEN** the file is written
- **THEN** a concurrent reader SHALL observe either the previous content or the new content, never a partial file

#### Scenario: An interleaved external write is not silently reported as merged

- **WHEN** the file changes on disk between the request's read and its write
- **THEN** the outcome SHALL NOT be reported to the user as having preserved that external change

### Requirement: Base model is editable through the model picker

The settings section SHALL let the user set, change, and clear the shared base `model` through the same registry-backed picker used for chain entries.

#### Scenario: Setting the base model

- **WHEN** no base `model` is configured and the user picks a model in the base-model control
- **AND** saves
- **THEN** `model` SHALL be written with the picked `provider` and `id`
- **AND** every worker chain's displayed tail SHALL name that model

#### Scenario: Clearing the base model

- **WHEN** a base `model` is configured and the user activates its clear control
- **AND** saves
- **THEN** `model` SHALL be written as absent

### Requirement: Recommended defaults can be staged in one action

The settings section SHALL offer a single "use recommended defaults" action that stages a resilient configuration into the unsaved draft, derived from the live model registry, without writing to disk until the user saves.

#### Scenario: Defaults are staged, not written

- **WHEN** the user activates the recommended-defaults action and the staged result differs from the saved configuration
- **THEN** the draft SHALL be marked dirty and the host save control enabled
- **AND** the configuration file SHALL be unchanged until the user saves

#### Scenario: Staged content

- **WHEN** the registry contains at least one candidate model
- **THEN** the action SHALL stage the same ordered chain (at most three entries, no duplicate `provider/id`, each with `cooldownHours` 1) for the observer, reflector, and dropper workers
- **AND** SHALL stage `debug` and `debugLog` as `true`
- **AND** SHALL leave every other key untouched

#### Scenario: Candidates come from the registry only

- **WHEN** the recommended chain is computed
- **THEN** every entry SHALL be a `provider/id` present in the live registry
- **AND** entries SHALL be ranked by a stated preference over the model id (`flash`, then `haiku`, then `mini`), preserving registry order within a rank
- **AND** a provider not yet present in the chain SHALL be preferred over a higher-ranked model of an already-present provider, filling remaining slots by rank only when fewer than three distinct providers qualify

#### Scenario: No candidate available

- **WHEN** the registry yields no model matching the preference ranking
- **THEN** the action SHALL be disabled
- **AND** an explanation SHALL be visible stating that no flash-, haiku- or mini-class model is available in the registry

#### Scenario: Existing chains are replaced only on confirmation

- **WHEN** any worker chain already has entries and the user activates the action
- **THEN** the user SHALL be asked to confirm before those chains are replaced in the draft
- **AND** declining SHALL leave the draft unchanged

### Requirement: Registry unavailability degrades visibly

When the dashboard model registry cannot be read, the chain editors SHALL remain readable and reorderable but SHALL NOT offer controls that require a registry.

#### Scenario: Registry request fails

- **WHEN** the registry request returns an error, a non-success status, or a malformed body
- **THEN** existing chain entries SHALL still render with their stored `provider` and `id`
- **AND** move, remove, and the per-entry `thinking`, `cooldownHours`, `contextWindow` controls SHALL keep working
- **AND** the add control, the base-model picker, every per-entry model picker, and the recommended-defaults action SHALL be non-interactive
- **AND** a visible message SHALL state that the model registry is unavailable and offer a retry

#### Scenario: Registry lists no models

- **WHEN** the registry request succeeds with an empty model list
- **THEN** the registry-dependent controls SHALL be non-interactive as in the failure case
- **AND** a visible message SHALL state that no credentialed models are available

#### Scenario: Registry request is pending

- **WHEN** the registry request has not yet resolved
- **THEN** the registry-dependent controls SHALL be disabled without showing the unavailable message

### Requirement: Blackhole model slots MAY follow a model role

When the roles plugin is installed, the base-model control and every chain entry (`model`, `observerModel`/`reflectorModel`/`dropperModel` and each `*FallbackModels` entry) SHALL offer the model-selector Role tab. Saving a role-bound slot SHALL write the role's current concrete `ModelRef` (`provider`, `id`, and `thinking` from the resolved level) to `pi-blackhole-config.json` and record a role binding for that slot, so later role or preset changes re-project the slot. `pi-blackhole-config.json` SHALL only ever contain concrete `ModelRef` values — never a role ref. Per-entry `cooldownHours` and `contextWindow` SHALL be preserved across re-projection.

#### Scenario: Role-bound observer is written concretely
- **GIVEN** `fast` resolves to `anthropic/claude-haiku-4-5:low`
- **WHEN** the user sets the observer primary to `@fast` and saves
- **THEN** `observerModel` SHALL be written as `{provider:"anthropic", id:"claude-haiku-4-5", thinking:"low"}`
- **AND** the slot SHALL be recorded as bound to `@fast`

#### Scenario: Preset change rewrites only bound slots
- **GIVEN** `observerModel` is bound to `@fast` and `reflectorModel` is a direct model
- **WHEN** the active preset reassigns `fast`
- **THEN** `observerModel` SHALL be rewritten with the new concrete model
- **AND** `reflectorModel` and all unmanaged keys SHALL be left untouched

#### Scenario: Binding follows a reordered chain entry
- **GIVEN** `observerFallbackModels[0]` is bound to `@fast` and `observerFallbackModels[1]` is direct
- **WHEN** the user swaps the two entries and saves
- **THEN** the binding SHALL follow the entry to `observerFallbackModels[1]` AND `observerFallbackModels[0]` SHALL be unbound

#### Scenario: Removing an entry removes its binding
- **WHEN** a role-bound chain entry is removed and saved
- **THEN** its binding SHALL be removed and no later projection SHALL write to that position

#### Scenario: Slot shows binding status
- **WHEN** a role-bound slot is `dangling` or `detached`
- **THEN** the slot SHALL display that status with the role name and the concrete value currently in the file

#### Scenario: Binding an unassigned role is rejected
- **WHEN** the user sets a slot to a role that has no assignment and saves
- **THEN** the save SHALL be rejected with an error naming the role
- **AND** `pi-blackhole-config.json` and existing bindings SHALL be unchanged

#### Scenario: Roles plugin absent while bindings exist
- **GIVEN** slots were bound while the roles plugin was installed and the plugin is then disabled or uninstalled
- **WHEN** the blackhole settings render and the user saves
- **THEN** slots SHALL show their concrete values without a Role tab
- **AND** the save SHALL write concrete values only and SHALL NOT alter the stored bindings
- **AND** when the roles plugin returns, any slot whose file value no longer matches its last projected value SHALL be `detached`, not overwritten

#### Scenario: Cooldown survives re-projection
- **GIVEN** a role-bound fallback entry has `cooldownHours: 2`
- **WHEN** its role is reassigned
- **THEN** the re-projected entry SHALL still carry `cooldownHours: 2`

### Requirement: Chain slots render role refs and notices through the shared recipes
A role-bound chain entry's summary SHALL render its ref through the shared role-ref display (`data-testid="blackhole-chain-<worker>-entry-<i>-role"` kept on the role token) and its binding status per `role-model-bindings` "Binding status reads the same everywhere" (`…-role-status` + `data-status` kept). The level-drop notice (`blackhole-chain-<worker>-<i>-level-drop`) SHALL be a warning-severity callout with an icon and no emoji, reading "Thinking level <level> isn't supported by <model>, so the level was dropped." (the base requirement "Model fallback chains are editable as ordered lists" requires the notice to state that the level was dropped). The `RoleRef` model in a slot summary SHALL be the concrete value currently in `pi-blackhole-config.json`, so a detached or dangling slot still shows that value (base scenario "Slot shows binding status"). Severity tokens in `BlackholeSettings.tsx` SHALL be referenced without hex fallbacks (`var(--severity-error-border)`, not `var(--severity-error-border,#ef4444)`).

#### Scenario: Level drop uses the shared notice
- **WHEN** a chain entry's model is changed to one that does not support its thinking level `high`
- **THEN** the level-drop element is a warning callout whose text contains "high" and "so the level was dropped", and contains no emoji

#### Scenario: No hex fallbacks remain
- **WHEN** `BlackholeSettings.tsx` is scanned
- **THEN** no `var(--severity-*,#…)` fallback form remains
