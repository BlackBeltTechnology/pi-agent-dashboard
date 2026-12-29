# Chat display preferences

## Purpose

Global + per-session preferences gating which chat-view elements render
(token stats bar, context usage bar, reasoning blocks, tool calls, tool
result bodies, turn metadata, debug events). Replaces the legacy
`show-debug-tools` localStorage flag with a server-managed, multi-axis
opt-out so non-technical users can hide noise without learning what
"thinking" or "tool result" means first. `ask_user` is non-hidable.

See change: configurable-chat-display.

## Requirements

### Requirement: Global display preferences SHALL gate chat-view elements
The dashboard MUST persist a `DisplayPrefs` object in `preferences.json` controlling which chat-view elements render. The schema SHALL include boolean flags for `tokenStatsBar`, `contextUsageBar`, `reasoning`, `toolResults`, `turnMetadata`, `debugTools`, plus a `toolCalls` sub-object with core booleans `read`, `bash`, `edit`, `generic` and an open keyspace for the tool-call categories that plugins declare (`plugin-manifest-registries`), plus a `customEventGroups` sub-object mapping custom event group ids to booleans. The schema SHALL also include a numeric `reasoningAutoCollapseMs` controlling how long a live-streamed reasoning block stays expanded after it completes before auto-collapsing.

`reasoningAutoCollapseMs` SHALL default to `30000` (30 seconds). A value of `0` SHALL mean "never auto-collapse" — a live-streamed reasoning block stays expanded until the user collapses it. The value SHALL only affect live-streamed reasoning blocks; replayed blocks are unaffected.

A `toolCalls` key that is not a core category SHALL be kept as stored, whether or not a loaded plugin declares it, and an absent key SHALL resolve to the declaring plugin's `default`. Core presets and defaults SHALL set only the core categories. Existing stored `toolCalls.agent` values SHALL keep working when the subagents plugin declares `agent`.

`customEventGroups` SHALL be an open keyspace keyed by the group ids defined in the custom event groups configuration. A group id absent from the object SHALL resolve to that group's configured `default` visibility, so a preferences file that predates a group never hides it implicitly.

#### Scenario: Reasoning hidden when disabled
- **GIVEN** global `displayPrefs.reasoning = false`
- **WHEN** the chat view renders a turn containing reasoning content
- **THEN** no reasoning block SHALL render
- **AND** `reasoningAutoCollapseMs` SHALL have no effect

#### Scenario: Default auto-collapse delay
- **GIVEN** a `DisplayPrefs` object with no explicit `reasoningAutoCollapseMs`
- **WHEN** it is loaded or merged from a preset
- **THEN** the effective value SHALL be `30000`

#### Scenario: Legacy preferences file is backfilled
- **GIVEN** a persisted `preferences.json` whose `displayPrefs` predates the field and has no `reasoningAutoCollapseMs`
- **WHEN** the preferences store loads it
- **THEN** `reasoningAutoCollapseMs` SHALL be set to `30000` before it reaches any client
- **AND** the client SHALL never observe `reasoningAutoCollapseMs` as `undefined`

#### Scenario: Partial PATCH preserves the field
- **GIVEN** a stored `reasoningAutoCollapseMs` value
- **WHEN** a `PATCH /api/preferences/display` updates a different display field and omits `reasoningAutoCollapseMs`
- **THEN** the stored and broadcast `reasoningAutoCollapseMs` SHALL retain its prior value
- **AND** SHALL NOT be reset to `undefined`

#### Scenario: Unknown group id falls back to its configured default
- **GIVEN** a stored `customEventGroups` object that has no key for a configured group
- **WHEN** effective visibility for that group is computed
- **THEN** the group's configured `default` SHALL be used
- **AND** the group SHALL NOT be treated as hidden merely because the key is absent

#### Scenario: Stored agent value survives the migration
- **GIVEN** a stored `toolCalls = { read:true, bash:true, edit:true, agent:false, generic:true }`
- **WHEN** a release whose core defaults lack `agent` loads it with the subagents plugin loaded
- **THEN** `Agent` rows SHALL stay hidden
- **AND** the stored `agent:false` SHALL be unchanged after any display PATCH

#### Scenario: Stored agent value is kept while the plugin is absent
- **GIVEN** a stored `toolCalls.agent = false` and the subagents plugin not loaded
- **WHEN** preferences load and a display PATCH saves another field
- **THEN** the stored `toolCalls.agent` SHALL still be `false`

#### Scenario: Core presets set no plugin category
- **WHEN** any built-in preset is applied
- **THEN** its `toolCalls` object SHALL contain only `read`, `bash`, `edit` and `generic`

### Requirement: Per-session overrides SHALL deep-merge over global prefs
Per-session `displayPrefsOverride` SHALL deep-merge over the global `DisplayPrefs` via `mergeDisplayPrefs`. Scalar and numeric fields present in the override SHALL win over the global value; absent fields SHALL fall through to global. `reasoningAutoCollapseMs` SHALL follow the same rule, and an override value of `0` SHALL be preserved (not coerced to the default).

#### Scenario: Boolean override wins
- **GIVEN** global `displayPrefs.reasoning = true`, `tokenStatsBar = true`
- **AND** session override `{ reasoning: false }`
- **WHEN** effective prefs are computed
- **THEN** the result has `reasoning: false` and `tokenStatsBar: true`

#### Scenario: Numeric override precedence
- **GIVEN** global `reasoningAutoCollapseMs = 30000`
- **AND** session override `{ reasoningAutoCollapseMs: 0 }`
- **WHEN** effective prefs are computed
- **THEN** the result has `reasoningAutoCollapseMs: 0`

### Requirement: Display prefs SHALL be controllable via REST and broadcast over WS

The server SHALL expose:

- `GET /api/preferences/display` returning the current `DisplayPrefs` or HTTP 200 with `displayPrefs: undefined` when never seeded.
- `PATCH /api/preferences/display` accepting `Partial<DisplayPrefs>` and deep-merging into the stored prefs (`toolCalls` and `customEventGroups` merged field-by-field).

On any successful PATCH, the server MUST broadcast `display_prefs_updated { prefs: DisplayPrefs }` to every connected browser socket. Connected clients MUST update their local store on receipt without page reload.

The server MUST ALSO send a `display_prefs_updated { prefs }` snapshot to each browser socket on connect (within the `wss.on("connection")` handshake, alongside the `pinned_dirs_updated` / `favorite_models_updated` / `workspaces_updated` snapshots), **only when the stored prefs are defined**. This gives display-prefs the same reconnect self-healing as every sibling preference: a client that missed a live broadcast (socket not `OPEN` at broadcast time — the broadcast fan-out skips non-`OPEN` sockets and never replays) recovers the current prefs on its next connect without a full page reload. When prefs are undefined (seedless install), the server MUST NOT send the connect snapshot, so a genuine first launch still opens the first-launch modal exactly once.

A browser-to-server WS message `setSessionDisplayPrefs { sessionId, override }` SHALL update the per-session override. `override: null` clears it.

The server SHALL broadcast `session_updated` with `updates.displayPrefsOverride: null` (not `undefined`) so the field survives JSON serialization. The client's `getSessionOverride` SHALL normalize `null` to `undefined` before returning to consumers, so a cleared session merges as pure global prefs and its "modified" indicator turns off without a page reload.

#### Scenario: PATCH broadcasts to other tabs
- **GIVEN** two browser tabs A and B connected to the same server
- **WHEN** tab A PATCHes `{ debugTools: true }`
- **THEN** tab B receives `display_prefs_updated` and its store reflects `debugTools: true` without reload

#### Scenario: Connect snapshot re-delivers seeded prefs on reconnect
- **GIVEN** stored prefs are defined AND a browser missed a `display_prefs_updated` broadcast because its socket was not `OPEN`
- **WHEN** the browser reconnects and completes the WS handshake
- **THEN** the server SHALL send `display_prefs_updated { prefs }` as part of the connect snapshot
- **AND** the client's local store SHALL reflect the current prefs without a page reload

#### Scenario: Seedless install sends no connect snapshot
- **GIVEN** the stored prefs are `undefined` (fresh install, never seeded)
- **WHEN** a browser connects and completes the WS handshake
- **THEN** the server SHALL NOT send a `display_prefs_updated` snapshot
- **AND** the client's mount `GET /api/preferences/display` SHALL return `undefined` and open the first-launch modal exactly once

#### Scenario: Clearing override broadcasts null, not empty
- **GIVEN** a session with an active override
- **WHEN** a browser sends `setSessionDisplayPrefs { sessionId, override: null }`
- **THEN** the broadcast `session_updated` carries `updates.displayPrefsOverride: null`
- **AND** `JSON.stringify` does not drop the field
- **AND** all connected browsers apply the clear

#### Scenario: Client normalizes cleared override to undefined
- **GIVEN** a session whose in-memory record carries `displayPrefsOverride: null` after applying a clearing `session_updated` broadcast
- **WHEN** a consumer reads the override via `getSessionOverride(sessionId)`
- **THEN** the returned value SHALL be `undefined`, not `null`
- **AND** `useDisplayPrefs` SHALL merge to pure global prefs (no override applied)
- **AND** the `ChatViewMenu` "modified" pill SHALL NOT render for that session

#### Scenario: PATCH deep-merges toolCalls
- **GIVEN** stored `toolCalls = { read:true, bash:true, edit:true, agent:true, generic:true }`
- **WHEN** a PATCH body of `{ toolCalls: { bash: false } }` is applied
- **THEN** stored `toolCalls.bash = false` and every other `toolCalls.*` field is unchanged

#### Scenario: PATCH deep-merges customEventGroups
- **GIVEN** stored `customEventGroups = { memory:false, search:true, subagents:true }`
- **WHEN** a PATCH body of `{ customEventGroups: { search: false } }` is applied
- **THEN** stored `customEventGroups.search = false` and every other `customEventGroups.*` field is unchanged
- **AND** the merge SHALL NOT drop keys for groups absent from the PATCH body

### Requirement: First-launch SHALL prompt the user to choose a preset

When the client receives a `GET /api/preferences/display` response that is **successful (HTTP 200) AND indicates prefs have never been seeded** (`displayPrefs === undefined`), it MUST display a one-shot modal offering three presets: `simple`, `standard`, `everything`. A failed or denied GET (non-2xx, e.g. HTTP 403 `network_not_allowed`, or a network error) MUST NOT open the first-launch modal — a transport/authorization failure SHALL NOT be treated as a fresh install.

On submit, the client SHALL PATCH the chosen preset. On dismiss (Esc or backdrop), the client SHALL PATCH the `standard` preset. Either action MUST close the modal **immediately and locally on every outcome path**, independent of any `display_prefs_updated` WS broadcast AND independent of whether the PATCH succeeds: the client SHALL set its local `displayPrefs` to the chosen preset (`DISPLAY_PRESETS[key]`), optionally refined by the PATCH response body `{ displayPrefs }` when it is readable, and SHALL run its close callback on success, on a non-2xx response, and on a thrown/rejected fetch alike. The modal's dismissal MUST NOT depend on a server-to-client round-trip completing, and a failed PATCH MUST NOT strand the modal open.

#### Scenario: Undefined prefs trigger modal only on a successful GET
- **GIVEN** a fresh install with no `displayPrefs` in `preferences.json`
- **WHEN** the client loads and `GET /api/preferences/display` returns HTTP 200 with `displayPrefs: undefined`
- **THEN** the first-launch modal mounts

#### Scenario: Failed GET does not open the modal
- **GIVEN** the mount `GET /api/preferences/display` returns a non-2xx response (e.g. 403) or fails at the transport layer
- **WHEN** the client finishes its load sequence
- **THEN** the first-launch modal SHALL NOT mount
- **AND** the client SHALL NOT treat the failure as a seedless first launch

#### Scenario: Continue closes the modal without any broadcast
- **GIVEN** the first-launch modal is open AND the browser WebSocket is not `OPEN` (mid-reconnect or suspended)
- **WHEN** the user selects a preset and clicks Continue and the PATCH returns HTTP 200
- **THEN** the client SHALL set local `displayPrefs` (to the preset, refined by the response body) and the modal SHALL close
- **AND** the close SHALL NOT wait for a `display_prefs_updated` broadcast

#### Scenario: Failed PATCH still closes the modal
- **GIVEN** the first-launch modal is open
- **WHEN** the user clicks Continue or Skip and the `PATCH /api/preferences/display` fails (non-2xx or network error)
- **THEN** the client SHALL still set local `displayPrefs` to the chosen preset and the modal SHALL close
- **AND** the modal SHALL NOT remain open waiting on a retry or a broadcast

#### Scenario: Dismiss defaults to standard and closes locally
- **GIVEN** the first-launch modal is open
- **WHEN** the user presses Esc
- **THEN** the client PATCHes `DISPLAY_PRESETS.standard`, sets local `displayPrefs` from the response (or the `standard` preset on fallback), and the modal closes permanently
- **AND** the close SHALL NOT depend on the WS broadcast

#### Scenario: Already-seeded prefs suppress modal
- **GIVEN** `preferences.json` already contains a `displayPrefs` object
- **WHEN** the client loads
- **THEN** the first-launch modal does NOT mount

#### Scenario: Modal renders on both mobile and desktop layouts
- **GIVEN** a genuinely seedless first launch (200 GET with `displayPrefs: undefined`)
- **WHEN** the client renders the desktop side-by-side layout OR the mobile layout
- **THEN** the first-launch modal SHALL mount in either layout
- **AND** the modal SHALL NOT be gated on viewport / `isMobile` — the seedless condition alone determines whether it opens

### Requirement: Legacy localStorage debug toggle SHALL migrate once

On first client hydration after upgrade, if `localStorage["show-debug-tools"]` exists, the client MUST PATCH `{ debugTools: <localStorage value as boolean> }` and remove the localStorage key. The migration MUST be idempotent — after the key is absent, no further action.

#### Scenario: Legacy true value migrates
- **GIVEN** `localStorage["show-debug-tools"] === "true"` and `displayPrefs.debugTools === false`
- **WHEN** the client hydrates
- **THEN** the client PATCHes `{ debugTools: true }`, removes the localStorage key, and subsequent loads do not re-PATCH

### Requirement: Per-session override popover SHALL auto-flip direction

The `⚙ View` popover (`ChatViewMenu`) SHALL stay fully within its boundary by
delegating its open-direction and height decision to the shared
`usePopoverFlip` hook (see capability `popover-viewport-positioning`).

The popover SHALL open toward the side of the button with MORE available space
(below when below-space is larger, otherwise above), with no minimum
below-space threshold. From its session-header mount this means it opens downward.
Its height SHALL be clamped to that space; only the row list SHALL scroll, and
the footer actions SHALL stay visible. The list SHALL NOT scroll horizontally.

The direction SHALL be recomputed on each open and on viewport resize while open.

#### Scenario: Popover opens downward by default
- **GIVEN** the `⚙ View` button is in the upper half of the viewport
- **WHEN** the user clicks the button
- **THEN** the popover renders below the button

#### Scenario: Popover flips upward near viewport bottom
- **GIVEN** the `⚙ View` button has more space above than below, even when more than 200px is free below
- **WHEN** the user clicks the button
- **THEN** the popover renders above the button
- **AND** the footer (Reset, Set as global) is on-screen while the row list scrolls

#### Scenario: No horizontal scroll
- **GIVEN** the popover is open
- **WHEN** it renders its widest row, with every section visible
- **THEN** the row list's scroll width SHALL equal its client width

#### Scenario: Flip re-evaluates on viewport resize
- **GIVEN** the popover is open and positioned downward
- **WHEN** the viewport is resized so the popover would extend past the bottom
- **THEN** the popover re-positions itself upward within the same open session

### Requirement: Per-session View popover retains instant apply; Settings panel defers

The per-session display-preferences popover (the "⚙ View" `ChatViewMenu`) SHALL continue to apply changes instantly via `setSessionDisplayPrefs` on each toggle. The Settings-panel global display-preferences section SHALL NOT apply on each toggle; it SHALL buffer into the Settings draft and persist via the unified Save (see `settings-panel`). The `PATCH /api/preferences/display` endpoint and its `display_prefs_updated` WS broadcast SHALL remain unchanged; only the Settings-panel call timing moves from on-change to on-save.

#### Scenario: View popover still applies instantly
- **GIVEN** a selected session and the ⚙ View popover open
- **WHEN** the user toggles a display-preference axis in the popover
- **THEN** the client SHALL send `setSessionDisplayPrefs { sessionId, override }` immediately
- **AND** the chat view SHALL reflect the change without a separate save step

#### Scenario: Settings-panel display section does not autosave
- **WHEN** the user toggles a global display-preference axis in the Settings panel
- **THEN** no `PATCH /api/preferences/display` SHALL be sent until the user saves
- **AND** the global prefs SHALL persist via the unified Save fan-out

### Requirement: Reserve-process-line-at-idle display preference
`DisplayPrefs` SHALL include a boolean field `reserveProcessLineAtIdle` that controls whether a session card's PROCESS region keeps one line of reserved height while the session is idle. It SHALL be part of all three presets and of the sparse merge, exactly like other top-level `DisplayPrefs` booleans.

#### Scenario: Field present in every preset
- **GIVEN** the `DISPLAY_PRESETS` map
- **WHEN** any preset is read
- **THEN** it SHALL define `reserveProcessLineAtIdle` as a boolean
- **AND** `simple` and `standard` SHALL default it to `false`
- **AND** `everything` SHALL default it to `true`

#### Scenario: Per-session override wins over global
- **GIVEN** global prefs with `reserveProcessLineAtIdle: false`
- **AND** a per-session override with `reserveProcessLineAtIdle: true`
- **WHEN** `mergeDisplayPrefs(global, override)` is evaluated
- **THEN** the effective value SHALL be `true`

#### Scenario: Absent override falls back to global
- **GIVEN** global prefs with `reserveProcessLineAtIdle: true`
- **AND** a per-session override that omits `reserveProcessLineAtIdle`
- **WHEN** `mergeDisplayPrefs(global, override)` is evaluated
- **THEN** the effective value SHALL be `true`

#### Scenario: Configurable from the settings surfaces
- **GIVEN** the global Settings panel
- **WHEN** the user toggles "Reserve process line at idle"
- **THEN** the global `reserveProcessLineAtIdle` SHALL be patched
- **AND** the per-session chat-view menu SHALL expose the same control as an override, marked when it differs from global

### Requirement: Notify minimum-level display preference

`DisplayPrefs` SHALL include a field `notifyMinLevel` of type
`"all" | "success" | "warnings" | "errors"` controlling the minimum
`ctx.ui.notify` level that renders as a chat row. It SHALL be part of all three
presets and of the sparse merge, exactly like other top-level `DisplayPrefs`
fields.

The severity ladder SHALL be `info < success < warning < error`. `success`
SHALL rank ABOVE `info` — a success notify reports an outcome, whereas info is
chatter — so `"success"` means "outcomes and problems, no chatter". This
ordering is a deliberate product decision and SHALL be documented at the type
definition.

The axis SHALL NOT include an "off" value. `"errors"` is its floor: an
`error`-level notify SHALL render at every setting.

Neither write path validates the value: `PATCH /api/preferences/display` merges
the partial as stored, the per-session override is persisted as received, and
the preferences file is a documented hand-editable surface. The predicate SHALL
therefore treat an unrecognized `notifyMinLevel` value as `"all"`, so that no
stored value can suppress an `error` notify.

`shared` SHALL export a single predicate that decides visibility of one row
against one `notifyMinLevel`. Both chat-view gate sites SHALL consume that one
predicate rather than re-deriving the comparison. Because `shared` cannot import
the client row type, the predicate SHALL accept a structural row shape covering
only the discriminator fields, and each gate site SHALL adapt its local object
to that shape rather than re-implementing the check against its own field names.

#### Scenario: Field present in every preset
- **GIVEN** the `DISPLAY_PRESETS` map
- **WHEN** any preset is read
- **THEN** it SHALL define `notifyMinLevel`
- **AND** `simple`, `standard` and `everything` SHALL all default it to `"all"`

#### Scenario: Level ranking places success above info
- **GIVEN** `notifyMinLevel = "success"`
- **WHEN** visibility is evaluated for each level
- **THEN** `success`, `warning` and `error` SHALL be visible
- **AND** `info` SHALL be hidden

#### Scenario: Errors survive the strictest setting
- **GIVEN** `notifyMinLevel = "errors"`
- **WHEN** visibility is evaluated for an `error`-level notify
- **THEN** it SHALL be visible
- **AND** no value of `notifyMinLevel` SHALL exist that hides it

#### Scenario: Unrecognized minimum-level value fails open
- **GIVEN** a persisted or overridden `notifyMinLevel` that is not one of `all`, `success`, `warnings`, `errors`
- **WHEN** visibility is evaluated for notify rows at every level
- **THEN** the floor SHALL be treated as `"all"`
- **AND** every notify row SHALL be visible, including `error`
- **AND** the comparison SHALL NOT yield `false` for all rows via an undefined rank

#### Scenario: Unrecognized level normalizes to info
- **GIVEN** a notify row whose `params.level` is absent or is not one of `info`, `success`, `warning`, `error`
- **WHEN** visibility is evaluated
- **THEN** the level SHALL be treated as `info`, matching `normalizeNotifyLevel`

#### Scenario: Per-session override wins over global
- **GIVEN** global prefs with `notifyMinLevel: "all"`
- **AND** a per-session override with `notifyMinLevel: "errors"`
- **WHEN** `mergeDisplayPrefs(global, override)` is evaluated
- **THEN** the effective value SHALL be `"errors"`

#### Scenario: Absent override falls back to global
- **GIVEN** global prefs with `notifyMinLevel: "warnings"`
- **AND** a per-session override that omits `notifyMinLevel`
- **WHEN** `mergeDisplayPrefs(global, override)` is evaluated
- **THEN** the effective value SHALL be `"warnings"`

#### Scenario: Legacy preferences file is backfilled
- **GIVEN** a persisted `preferences.json` whose `displayPrefs` predates the field and has no `notifyMinLevel`
- **WHEN** the preferences store loads it
- **THEN** `notifyMinLevel` SHALL be set to `"all"` before it reaches any client
- **AND** the client SHALL never observe `notifyMinLevel` as `undefined`

#### Scenario: Partial PATCH preserves the field
- **GIVEN** a stored `notifyMinLevel` value
- **WHEN** a `PATCH /api/preferences/display` updates a different display field and omits `notifyMinLevel`
- **THEN** the stored and broadcast `notifyMinLevel` SHALL retain its prior value
- **AND** SHALL NOT be reset to `undefined`

#### Scenario: Configurable from both settings surfaces
- **GIVEN** the global Settings panel
- **WHEN** the user changes the notify-level control
- **THEN** the global `notifyMinLevel` SHALL be patched
- **AND** the per-session chat-view menu SHALL expose the same 4-value control as an override, marked when it differs from global

### Requirement: Notify rows SHALL be hidable; blocking asks SHALL NOT

The rule that inline interactive-UI rows always render SHALL be narrowed to
**blocking** interactive rows. A `ctx.ui.notify` row is fire-and-forget —
nothing in the session waits on it — and SHALL be gated by `notifyMinLevel`.

A row that solicits an answer (`ask_user`, `select`, `confirm`, `input`, and any
future prompt kind) SHALL remain non-hidable at every value of every display
preference, because hiding an unanswered ask stalls the session with no visible
cause.

The gate SHALL identify a notify row by its own discriminator, and SHALL NOT
identify it by `role === "interactiveUi"` nor by the presence of a level field.
The predicate SHALL fail open: a row it cannot positively classify as a notify
SHALL render.

#### Scenario: A blocking ask renders at the strictest setting
- **GIVEN** `notifyMinLevel = "errors"`
- **WHEN** the chat view renders an unanswered `ask_user`, `select`, `confirm` or `input` row
- **THEN** the row SHALL render
- **AND** the session SHALL remain answerable

#### Scenario: Unclassifiable interactive row renders
- **GIVEN** an `interactiveUi` row that the notify predicate does not positively identify as a notify
- **WHEN** visibility is evaluated at any `notifyMinLevel`
- **THEN** the row SHALL render

### Requirement: reasoningInlineFlow and customEventGroups display preferences
`DisplayPrefs` SHALL include `reasoningInlineFlow: boolean` and `customEventGroups: Record<string, boolean>`. `reasoningInlineFlow` SHALL default to `false` in every preset (`simple`, `standard`, `everything`) and in the legacy-backfill path. `customEventGroups` SHALL default to an object seeding each configured group id with that group's configured `default` visibility, so out-of-the-box behavior matches the shipped configuration.

The `customEntryFallback` boolean is REMOVED from `DisplayPrefs`; the catch-all `other` group entry in `customEventGroups` replaces it.

The legacy defaults SHALL be injected at every `DisplayPrefs` construction site for persisted prefs — the server's per-field backfill (`backfillDisplayPrefs`) and the `setDisplayPrefs` base/merged literals — not only in `mergeDisplayPrefs`, because a legacy file without the fields must resolve to the defaults (a missing `customEventGroups` backfill would leave every group gate `undefined` and hide custom rows for existing users). `mergeDisplayPrefs` SHALL resolve `reasoningInlineFlow` as a plain top-level arm (override value when present, else global), and SHALL resolve `customEventGroups` by shallow field-by-field merge, exactly as it resolves `toolCalls` — an override key present wins for that group id only, and every group id absent from the override falls through to the global value. Existing persisted preferences files and per-session overrides without the new fields SHALL load unchanged and resolve to the defaults.

#### Scenario: Defaults preserve current behavior
- **WHEN** a preferences file predates the new fields (or a fresh preset is applied)
- **THEN** the effective prefs SHALL resolve `reasoningInlineFlow` to `false`
- **AND** `customEventGroups` SHALL resolve each configured group to its configured `default`
- **AND** a legacy global file without the fields SHALL resolve them via the server backfill (not stay `undefined`)

#### Scenario: Per-session override wins
- **WHEN** a per-session override sets `reasoningInlineFlow`
- **THEN** `mergeDisplayPrefs` SHALL return the override value for that field and the global value for every other field

#### Scenario: Per-session override merges customEventGroups field-by-field
- **GIVEN** global `customEventGroups = { memory:false, search:true }`
- **AND** a per-session override `{ customEventGroups: { memory: true } }`
- **WHEN** effective prefs are computed
- **THEN** the result SHALL have `customEventGroups.memory = true` and `customEventGroups.search = true`
- **AND** the override SHALL NOT replace the whole object

#### Scenario: PATCH round-trips the new fields
- **WHEN** a client PATCHes `/api/preferences/display` with the new fields (globally or as a per-session override)
- **THEN** the fields SHALL persist, broadcast via `display_prefs_updated`, and be included in the connect snapshot

### Requirement: customEntryFallback SHALL migrate once to the other group
On upgrade, any persisted `customEntryFallback` value SHALL be migrated to `customEventGroups.other` and the legacy
field removed, so a user who had already hidden custom chat entries does not have them reappear. The migration SHALL be
applied to the global `DisplayPrefs` and to every per-session `displayPrefsOverride` that carries the legacy field. The
migration SHALL be idempotent — once the legacy field is absent, no further action.

#### Scenario: Hidden custom entries stay hidden across upgrade
- **GIVEN** a persisted global `displayPrefs.customEntryFallback === false`
- **WHEN** the preferences store loads after upgrade
- **THEN** `customEventGroups.other` SHALL be `false`
- **AND** `customEntryFallback` SHALL no longer be present in the stored prefs

#### Scenario: Per-session override carrying the legacy field migrates too
- **GIVEN** a session whose `displayPrefsOverride` contains `customEntryFallback: false`
- **WHEN** the migration runs
- **THEN** that override SHALL carry `customEventGroups: { other: false }`
- **AND** SHALL no longer carry `customEntryFallback`

#### Scenario: Default-valued legacy field does not force an explicit key
- **GIVEN** a persisted `customEntryFallback === true` (the legacy default)
- **WHEN** the migration runs
- **THEN** the resulting effective visibility of the `other` group SHALL be visible
- **AND** the legacy field SHALL be removed

#### Scenario: Migration is idempotent
- **GIVEN** preferences that have already been migrated
- **WHEN** the preferences store loads again
- **THEN** no further migration SHALL occur
- **AND** an explicit user choice for `customEventGroups.other` SHALL NOT be overwritten

### Requirement: View popover footer SHALL offer Reset and Set as global

The `⚙ View` popover SHALL end in a pinned footer showing the number of
controls that differ from global (`N changed`; the tool-group mode counts once), a **Reset** action, and a **Set as global**
action. Both actions SHALL be disabled when no control
differs from global.

- **Reset** SHALL send `setSessionDisplayPrefs { sessionId, override: null }`.
- **Set as global** SHALL send `PATCH /api/preferences/display` with the
  session's EFFECTIVE display prefs, and only after a successful response SHALL
  send `setSessionDisplayPrefs { sessionId, override: null }`. On failure it
  SHALL show an inline error and keep the override.
- Neither action SHALL close the popover. It SHALL stay open, with the footer
  showing no success message, until the user closes it (Escape, outside click,
  the trigger, or the phone scrim).

#### Scenario: Reset returns the session to global
- **GIVEN** a session with a display override
- **WHEN** the user clicks Reset
- **THEN** the client sends `setSessionDisplayPrefs` with `override: null`
- **AND** the popover stays open

#### Scenario: Set as global promotes the session view
- **GIVEN** a session whose override sets `reasoning: false`
- **WHEN** the user clicks Set as global and the PATCH succeeds
- **THEN** the PATCH body carries `reasoning: false`
- **AND** the client then clears the session override
- **AND** the popover stays open

#### Scenario: Set as global failure keeps the override
- **GIVEN** a session with a display override
- **WHEN** the user clicks Set as global and the PATCH fails
- **THEN** an inline error is shown
- **AND** no `setSessionDisplayPrefs` is sent

#### Scenario: Mode counts as one change
- **GIVEN** a session whose only override is the Keep last mode
- **WHEN** the popover is open
- **THEN** the footer SHALL read `1 changed` and Reset SHALL be enabled

### Requirement: View popover SHALL render as a bottom sheet on phones

Below the `sm` breakpoint the `⚙ View` popover SHALL render as a fixed bottom
sheet at most 75% of the viewport height, over a scrim that closes it on tap,
with rows at least 44px tall. Desktop row sizing SHALL be unchanged.

#### Scenario: Phone bottom sheet
- **GIVEN** a viewport narrower than the `sm` breakpoint
- **WHEN** the user opens the `⚙ View` popover
- **THEN** it renders as a full-width bottom sheet over a scrim
- **AND** tapping the scrim closes it

### Requirement: Display-preferences menu SHALL mount in the session header

The per-session display-preferences popover (`⚙ View`, `ChatViewMenu`) SHALL render in the session header immediately after the chat/split/editor layout switch, and nowhere in the composer, the composer dock or a toolbar row inside `ChatView`. Its behavior (editing `displayPrefsOverride`, "Use global settings", the "modified" indicator) SHALL be unchanged, and it SHALL render only while a session is selected.

#### Scenario: View menu renders in the session header

- **GIVEN** a selected session
- **WHEN** the chat panel renders
- **THEN** the `⚙ View` `ChatViewMenu` SHALL appear within the session header, immediately after the layout switch
- **AND** it SHALL NOT appear in the composer or the composer dock

#### Scenario: View menu absent when no session selected

- **GIVEN** no session is selected
- **WHEN** the shell renders the landing/content area
- **THEN** the `⚙ View` menu SHALL NOT render

#### Scenario: Toggling prefs from the session header still works

- **GIVEN** the `⚙ View` menu mounted in the session header for a session
- **WHEN** the user toggles a display-preference axis in the popover
- **THEN** the client SHALL send `setSessionDisplayPrefs { sessionId, override }` exactly as before the relocation
- **AND** the chat view SHALL reflect the changed preference

### Requirement: Tool-call category for non-core tools SHALL come from the claim

The `toolCalls` display-preference category of a tool SHALL be resolved as follows: `ask_user` is never hidable; pi-core tools use their core category (`read` → `read`, `bash` → `bash`, `edit` and `write` → `edit`); any other tool uses the category its enabled `tool-renderer` claim names, else `generic`. Core SHALL NOT map a plugin's tool name to a category.

#### Scenario: Agent follows the subagents claim
- **GIVEN** the subagents plugin is enabled, declares category `agent`, and its `Agent` claim names it
- **WHEN** `displayPrefs.toolCalls.agent` is `false`
- **THEN** `Agent` rows SHALL be hidden

#### Scenario: Agent without the plugin is generic
- **GIVEN** the subagents plugin is not installed
- **WHEN** `displayPrefs.toolCalls.agent` is `false` and `displayPrefs.toolCalls.generic` is `true`
- **THEN** `Agent` rows SHALL be visible

### Requirement: Tool-call open-state display preferences

`DisplayPrefs` SHALL include the booleans `keepLastToolGroupOpen` and `openLastToolCall`, both `false` in every preset. They SHALL follow the same global value, sparse session override, merge, PATCH and broadcast rules as the other top-level fields. A preferences file without them SHALL load with both `false`, and a PATCH that omits them SHALL keep the stored values.

`shared` SHALL export one function that derives the tool-group mode from `toolGroupDefaultCollapsed` and `keepLastToolGroupOpen`: `folded` when the first is true, else `keep` when the second is true, else `auto`. The View menu, Settings and the chat view SHALL use it. Choosing a mode SHALL write both fields.

#### Scenario: Defaults keep today's behaviour
- **WHEN** any preset is applied, or a preferences file without the fields is loaded
- **THEN** both fields SHALL be `false`
- **AND** the mode SHALL be `folded` when the stored `toolGroupDefaultCollapsed` is true, else `auto`

#### Scenario: Partial PATCH preserves the fields
- **GIVEN** stored `keepLastToolGroupOpen = true` and `openLastToolCall = true`
- **WHEN** a PATCH changes another field
- **THEN** both SHALL still be `true` in the stored and broadcast preferences

#### Scenario: Both booleans true
- **GIVEN** `toolGroupDefaultCollapsed` and `keepLastToolGroupOpen` are both true
- **THEN** the mode SHALL be `folded`

### Requirement: View menu SHALL be grouped under headings with help

The View menu SHALL show its controls in this order under the headings Messages, Reasoning, Tool groups, Tool types, Extensions, Notifications and Layout. On/off controls SHALL be equal-width cells in three columns that show their state by a tick as well as colour, and toggling one SHALL NOT move another. The tool-group mode (Auto / Keep last / Folded) and the notification level (All / Outcomes / Problems / Failures) SHALL be single-choice pickers with all options visible.

Each control's accessible name SHALL contain its visible label, and no two controls in the menu SHALL share an accessible name, except for labels the user or a plugin defined. A label that does not fit SHALL be truncated with its full text available. Every heading SHALL have a `?` help control that explains each short label in its section; the help SHALL be fully visible inside the menu.

A control that has no effect SHALL be disabled without changing its stored value: "Outside" while "Files" is off, "Keep open" and "Full height" while reasoning is off, and "Open last" while "Results" is off.

#### Scenario: Sections and order
- **WHEN** the user opens the View menu
- **THEN** the seven headings SHALL appear in the stated order, each with a `?`

#### Scenario: Choosing Keep last for one session
- **GIVEN** global mode Auto and no session override
- **WHEN** the user picks Keep last in the View menu
- **THEN** the session override SHALL contain `toolGroupDefaultCollapsed: false` and `keepLastToolGroupOpen: true`
- **AND** the picker SHALL carry one override mark and the footer SHALL count one change

#### Scenario: Choosing the global's own mode
- **GIVEN** global mode Folded and a session override of Keep last
- **WHEN** the user picks Folded
- **THEN** the picker SHALL carry no override mark and SHALL NOT be counted as a change

#### Scenario: Notification picker
- **WHEN** the user picks Problems
- **THEN** the session override SHALL contain `notifyMinLevel: "warnings"`

#### Scenario: Dependent control is disabled
- **GIVEN** `openLastToolCall` is true
- **WHEN** the user turns Results off
- **THEN** "Open last" SHALL be disabled and the stored `openLastToolCall` SHALL still be true

#### Scenario: Help is not clipped
- **WHEN** the user opens the help of any heading, on desktop or in the phone sheet
- **THEN** the whole help text SHALL be reachable inside the menu's visible area

#### Scenario: User-defined event group
- **GIVEN** a configured event group with a long user-defined label
- **WHEN** the menu renders
- **THEN** the cell SHALL show the truncated label with the full label as its title and keep its width
