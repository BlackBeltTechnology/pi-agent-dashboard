# pi-agent-settings-editor Specification

## Purpose
Let a dashboard operator view and edit pi's GLOBAL `~/.pi/agent/settings.json` — through a typed
form for common settings and a raw JSON editor for every key — with validated, concurrency-safe,
lock-coordinated writes that apply to running sessions.

## Requirements

### Requirement: Read the global pi settings
Throughout this capability, `~/.pi/agent/settings.json` means `settings.json` in pi's agent directory:
`$PI_CODING_AGENT_DIR` (a leading `~` expanded) when set, else `~/.pi/agent`.

The dashboard SHALL expose a read of `~/.pi/agent/settings.json` returning the parsed settings object,
the raw file text, and a concurrency token. A leading byte-order mark SHALL be ignored when parsing. An
absent file SHALL read as an empty object with raw text `""` and token `"absent"`. An unparseable file
SHALL return its raw text, an empty settings object, a `parseError` message, and a token derived from
the raw bytes. The read SHALL be guarded by the same network guard as the dashboard config endpoints.
The project-scoped `<cwd>/.pi/settings.json` SHALL NOT be read.

#### Scenario: Existing file is returned with a token
- **GIVEN** `~/.pi/agent/settings.json` contains `{ "steeringMode": "all" }`
- **WHEN** a client reads the pi settings
- **THEN** the response SHALL contain `settings.steeringMode = "all"`, the raw file text, and a non-empty token

#### Scenario: Absent file reads as empty
- **GIVEN** `~/.pi/agent/settings.json` does not exist
- **WHEN** a client reads the pi settings
- **THEN** the response SHALL contain `settings = {}`, `raw = ""`, and token `"absent"`

#### Scenario: Unparseable file is surfaced, not hidden
- **GIVEN** the file contains `{ "steeringMode": ` (truncated JSON)
- **WHEN** a client reads the pi settings
- **THEN** the response SHALL contain the raw text and a `parseError`
- **AND** `settings` SHALL be `{}`

#### Scenario: Agent directory override is honoured
- **GIVEN** `PI_CODING_AGENT_DIR` is set to `/tmp/pi-alt` for the dashboard process
- **WHEN** a client reads or writes the pi settings
- **THEN** the dashboard SHALL use `/tmp/pi-alt/settings.json` and SHALL NOT touch `~/.pi/agent/settings.json`

#### Scenario: Byte-order mark is tolerated
- **GIVEN** the file starts with a UTF-8 BOM followed by `{ "steeringMode": "all" }`
- **WHEN** a client reads the pi settings
- **THEN** the response SHALL contain `settings.steeringMode = "all"` and no `parseError`

#### Scenario: Guarded like the config endpoints
- **WHEN** a request that fails the network guard reads the pi settings
- **THEN** the dashboard SHALL reject it exactly as it rejects `/api/config`

### Requirement: Typed patch of curated pi settings
The dashboard SHALL accept a typed PATCH limited to the following keys and types (dotted names address a leaf inside a block):

- Booleans: `hideThinkingBlock`, `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts`, `notices.reasoningDrops`, `compaction.enabled`, `branchSummary.skipPrompt`, `showHardwareCursor`, `terminal.showImages`, `terminal.clearOnShrink`, `terminal.showTerminalProgress`, `images.autoResize`, `images.blockImages`, `enableSkillCommands`, `collapseChangelog`, `enableAnalytics`, `warnings.anthropicExtraUsage`, `markdown.showLinkUrls`.
- Enumerations: `cacheWarming` (`"off"` | `"streaming"` | `"idle"`); `steeringMode`, `followUpMode` (`"all"` | `"one-at-a-time"`); `doubleEscapeAction` (`"tree"` | `"fork"` | `"none"`); `treeFilterMode` (`"default"` | `"no-tools"` | `"user-only"` | `"labeled-only"` | `"all"`); `defaultProjectTrust` (`"ask"` | `"always"` | `"never"`); `codemode.mode` (`"on"` | `"only"`); `markdown.mermaid` (`"off"` | `"final"` | `"streaming"`); `transport` (`"auto"` | `"sse"` | `"websocket"` | `"websocket-cached"`); `sessionShareDestination` (`"auto"` | `"gist"` | `"radius"`).
- Mixed values: `quietStartup` (`true` | `false` | `"header"`); `terminal.hyperlinks`, `terminal.trueColor` (`true` | `false` | `"auto"`); `terminal.images` (`"kitty"` | `"iterm2"` | `"auto"` | `false`).
- Non-negative integers: `compaction.reserveTokens`, `compaction.keepRecentTokens`, `branchSummary.reserveTokens`, `codemode.inlineBudget`, `thinkingBudgets.minimal`, `thinkingBudgets.low`, `thinkingBudgets.medium`, `thinkingBudgets.high`.
- Non-negative integer or exactly the string `"disabled"`, the canonical spelling the dashboard writes: `httpIdleTimeoutMs`, `websocketConnectTimeoutMs`. pi 1.5.0 documents both `0` and `"disabled"` as disabling the timeout; pi's runtime parser has accepted `"disabled"` (trimmed, case-insensitive) since 1.3.0 or earlier. Other spellings, and `"disabled"` on any other integer key, are rejected.
- Bounded integers: `terminal.imageWidthCells` (≥ 1), `editorPaddingX` (0 to 3), `autocompleteMaxVisible` (3 to 20).
- Strings: `externalEditor`, `sessionDir`, `shellPath`, `shellCommandPrefix`, `httpProxy`, `markdown.codeBlockIndent`, and `theme` (non-empty).
- `enabledModels`: an array of non-empty strings.

The default-model keys (`defaultProvider`, `defaultModel`, `defaultThinkingLevel`) are not in this set and stay rejected as today. The patch SHALL address leaf keys only (`enabledModels` is replaced whole): only provided leaves SHALL change, a `null` leaf SHALL delete that key, and a whole block (`compaction`, `branchSummary`, `codemode`, `terminal`, `images`, `markdown`, `warnings`, `thinkingBudgets`, `notices`) SHALL NOT be set to `null`. Every other key in the file, including unknown keys inside those blocks, SHALL survive unchanged. The one exception is a patch that touches `notices`. It first applies pi's legacy-notices migration, which deletes `showCacheMissNotices` (see "Notices rows mirror pi's legacy-notices migration"). Any other key in the patch, or a value of the wrong type or outside its range, SHALL reject the whole patch with `400` and per-field errors, writing nothing. For a key outside the set, the error SHALL point to the raw JSON editor. When the current file is unparseable, the patch SHALL be rejected with `400` and a `parseError`, writing nothing.

#### Scenario: Patch changes only the provided key
- **GIVEN** the file contains `packages`, `retry`, and `compaction: { enabled: true, futureKnob: 1 }`
- **WHEN** a client patches `compaction.reserveTokens = 20000`
- **THEN** the file SHALL contain `compaction: { enabled: true, futureKnob: 1, reserveTokens: 20000 }`
- **AND** `packages` and `retry` SHALL be deep-equal to their prior values

#### Scenario: Null deletes a key
- **GIVEN** the file contains `steeringMode: "all"`
- **WHEN** a client patches `steeringMode = null`
- **THEN** the file SHALL NOT contain `steeringMode`

#### Scenario: Wrong type rejects the whole patch
- **WHEN** a client patches `{ steeringMode: "all", compaction: { reserveTokens: -1 } }`
- **THEN** the response SHALL be `400` naming `compaction.reserveTokens`
- **AND** the file SHALL be byte-identical to before

#### Scenario: Out-of-range bounded integer is rejected
- **WHEN** a client patches `autocompleteMaxVisible = 25`
- **THEN** the response SHALL be `400` naming `autocompleteMaxVisible` and its 3 to 20 range
- **AND** nothing SHALL be written

#### Scenario: Newly typed scalar key is accepted
- **WHEN** a client patches `{ shellPath: "/bin/zsh", terminal: { images: false } }`
- **THEN** the file SHALL contain `shellPath: "/bin/zsh"` and `terminal.images: false`

#### Scenario: enabledModels is replaced whole
- **GIVEN** the file contains `enabledModels: ["anthropic/*", "openai/*"]`
- **WHEN** a client patches `enabledModels = ["anthropic/*", "opencode-go/muse-spark-1.3-contributor"]`
- **THEN** the file SHALL contain exactly that array

#### Scenario: Non-typed pi key is rejected with a pointer to JSON mode
- **WHEN** a client patches `{ defaultTools: ["read"] }` or `{ tuiMode: "regular" }`
- **THEN** the response SHALL be `400` naming the key and referring to the raw JSON editor
- **AND** nothing SHALL be written

#### Scenario: Patch over an unparseable file is refused
- **GIVEN** the file contains truncated JSON
- **WHEN** a client patches `steeringMode = "all"` with the matching token
- **THEN** the response SHALL be `400` with a `parseError`
- **AND** the file SHALL be byte-identical to before

#### Scenario: Timeout keys accept the disabled literal
- **WHEN** a client patches `httpIdleTimeoutMs = "disabled"` and `websocketConnectTimeoutMs = 0`
- **THEN** the write SHALL succeed and the file SHALL contain both values as sent
- **AND** a patch of `compaction.reserveTokens = "disabled"` SHALL be rejected with `400` naming `compaction.reserveTokens`
- **AND** a patch of `httpIdleTimeoutMs = "Disabled"` SHALL be rejected with `400` naming `httpIdleTimeoutMs`

### Requirement: Raw replacement of the whole file
The dashboard SHALL accept the full file text as a raw replacement. A body larger than 256 KiB SHALL be rejected with `413`. Before any write it SHALL verify:

- the text is valid JSON (a leading BOM is ignored) and the root is a plain object;
- `compaction.enabled`, `branchSummary.skipPrompt` and `hideThinkingBlock`, when present, are booleans;
- `compaction.reserveTokens`, `compaction.keepRecentTokens` and `branchSummary.reserveTokens`, when present, are non-negative integers;
- `steeringMode`, `followUpMode`, `defaultProjectTrust` and `quietStartup`, when present, hold one of their typed-patch values;
- `retry` and `retry.provider`, when present, are plain objects (not arrays) whose present fields obey the retry editor's rules: `enabled` is a boolean; `maxRetries`, `maxAgentDelayMs`, `provider.maxRetries` and `provider.maxRetryDelayMs` are non-negative integers; `baseDelayMs` and `provider.timeoutMs` are positive integers. Absent and unknown `retry` fields are accepted;
- `extensions`, `prompts`, `themes`, `enabledModels`, `defaultTools` and `npmCommand` are arrays of strings;
- `skills` is an array of strings or the legacy object form pi still accepts;
- `packages` is an array of strings or objects;
- `shellPath` and `shellCommandPrefix` are strings;
- `modelThinkingLevels` is an object whose values are valid thinking levels.

Keys not listed here SHALL NOT be type-checked and SHALL pass. The typed-patch keys added by this change are NOT checked in raw mode, so a value written by a newer pi never blocks a raw save. A failure SHALL return `400` with per-field errors and write nothing. A success SHALL write the object as 2-space-indented JSON with a trailing newline. An unparseable current file SHALL NOT block a raw replacement carrying the matching token.

#### Scenario: Unknown keys are accepted and persisted
- **WHEN** a client submits raw text `{ "someFutureKey": { "a": 1 } }` with a fresh token
- **THEN** the write SHALL succeed and the file SHALL contain `someFutureKey`

#### Scenario: Newer pi enum value passes raw mode
- **WHEN** a client submits raw text `{ "transport": "quic" }` with a fresh token
- **THEN** the write SHALL succeed

#### Scenario: Partial retry block is accepted
- **WHEN** a client submits raw text `{ "retry": { "enabled": true, "maxAgentDelayMs": 5000 } }` with a fresh token
- **THEN** the write SHALL succeed

#### Scenario: Raw retry values obey the retry editor's rules
- **WHEN** a client submits raw text `{ "retry": { "baseDelayMs": 0 } }`, `{ "retry": 5 }`, or `{ "retry": { "provider": [] } }`
- **THEN** the response SHALL be `400` naming the `retry` field
- **AND** nothing SHALL be written

#### Scenario: Legacy skills object is accepted
- **WHEN** a client submits raw text `{ "skills": { "customDirectories": ["~/s"] } }` with a fresh token
- **THEN** the write SHALL succeed

#### Scenario: Invalid JSON is rejected
- **WHEN** a client submits raw text `{ "a": 1,, }`
- **THEN** the response SHALL be `400`
- **AND** the file SHALL be byte-identical to before

#### Scenario: Non-object root is rejected
- **WHEN** a client submits raw text `[1, 2]`
- **THEN** the response SHALL be `400` and nothing SHALL be written

#### Scenario: Wrong-typed command key is rejected
- **WHEN** a client submits raw text `{ "npmCommand": "curl x | sh" }`
- **THEN** the response SHALL be `400` naming `npmCommand`
- **AND** nothing SHALL be written

#### Scenario: Wrong array element type is rejected
- **WHEN** a client submits raw text `{ "enabledModels": [123] }`
- **THEN** the response SHALL be `400` naming `enabledModels`

#### Scenario: Oversize body is rejected
- **WHEN** a client submits raw text larger than 256 KiB
- **THEN** the response SHALL be `413` in the same error envelope as the other rejections
- **AND** nothing SHALL be written and no session SHALL be reloaded

#### Scenario: Raw replacement repairs an unparseable file
- **GIVEN** the file contains truncated JSON and the client holds its token
- **WHEN** the client submits valid raw text with that token
- **THEN** the write SHALL succeed and the file SHALL parse

### Requirement: Default-model keys are not writable through this editor
`defaultProvider`, `defaultModel`, and `defaultThinkingLevel` SHALL be owned by the dashboard's Default
model controls. A typed patch containing any of them SHALL be rejected with `400`. A raw replacement
SHALL write these three keys with their on-disk values at write time (present or absent), regardless of
the submitted text, and its response SHALL list in `restoredKeys` each of the three whose submitted
value differed from the written value.

#### Scenario: Raw edit of defaultModel does not take effect
- **GIVEN** the file contains `defaultModel: "claude-opus-5-5"`
- **WHEN** a client submits raw text with `defaultModel: "other"` and an otherwise valid body
- **THEN** the written file SHALL contain `defaultModel: "claude-opus-5-5"`
- **AND** the response SHALL list `defaultModel` in `restoredKeys`

#### Scenario: Raw removal of a default key does not take effect
- **GIVEN** the file contains `defaultProvider: "anthropic"`
- **WHEN** a client submits raw text without `defaultProvider`
- **THEN** the written file SHALL still contain `defaultProvider: "anthropic"`

#### Scenario: Typed patch of defaultThinkingLevel is rejected
- **WHEN** a client patches `defaultThinkingLevel = "high"`
- **THEN** the response SHALL be `400` and nothing SHALL be written

### Requirement: Optimistic concurrency on every write
Every typed or raw write SHALL carry the token from a previous read. The dashboard SHALL compare it to
the token of the file as it is at write time; on mismatch it SHALL return `409` with the current
settings, raw text, and token, and SHALL write nothing. The token SHALL ignore whitespace, key order, and
the three default-model keys. Every successful write SHALL return the post-write settings, raw text, and
token. Two cases are outside this guarantee and SHALL be documented to the operator: a change a running
pi process made in memory and flushes after a dashboard write wins for the fields that process changed;
and when the file does not exist yet, a pi process that read it as absent before the dashboard created it
may replace the dashboard-created file.

#### Scenario: Concurrent external edit yields a conflict
- **GIVEN** a client read the settings and holds token T
- **AND** another process then changes `steeringMode` in the file
- **WHEN** the client writes with base token T
- **THEN** the response SHALL be `409` with the new token and current content
- **AND** the other process's change SHALL remain in the file

#### Scenario: Reformatting or reordering alone is not a conflict
- **GIVEN** a client holds token T
- **AND** the file is rewritten with different whitespace and a different key order but identical content
- **WHEN** the client writes with base token T
- **THEN** the write SHALL succeed

#### Scenario: Default model and a pi setting changed in one Save converge in either order
- **GIVEN** a client holds token T and has a dirty typed patch `steeringMode = "all"`
- **AND** the user also changed the dashboard Default model to `anthropic/claude-opus-5-5`
- **WHEN** the unified Save commits both, in either order
- **THEN** the file SHALL contain `steeringMode: "all"` and `defaultModel: "claude-opus-5-5"`
- **AND** neither commit SHALL fail with `409`

#### Scenario: A later pi flush wins only for the field pi changed
- **GIVEN** a running pi process has changed `steeringMode` in memory and not yet flushed
- **WHEN** a dashboard patch sets `compaction.reserveTokens = 20000` and pi's flush runs afterwards
- **THEN** the file SHALL contain pi's `steeringMode` and `compaction.reserveTokens: 20000`

#### Scenario: Successful write re-baselines the client
- **WHEN** a typed patch succeeds
- **THEN** the response SHALL contain the token of the file as written
- **AND** a following write with that token SHALL NOT conflict

### Requirement: Writes coordinate with pi's own settings lock
Dashboard writes to `~/.pi/agent/settings.json` (this editor, the default-model mirror, and the retry
editor) SHALL take the same advisory file lock pi takes when it writes the file — including when the file
does not yet exist — SHALL re-read and re-check the token while holding it, and SHALL replace the file
atomically without blocking other dashboard requests while waiting. When the lock cannot be acquired
within pi's own retry budget the write SHALL fail with `503` and nothing SHALL be written; the retry
editor's save SHALL map this to `503` as well. The lock SHALL always be taken on the
settings path itself, exactly as pi does, even when that path is a symbolic link; in
that case the link SHALL be preserved and its target updated. The lock SHALL be held only for the
re-read, token check, and replacement — validation and serialisation of the submitted content SHALL
happen before it is taken.

#### Scenario: Lock held by another process blocks the dashboard write
- **GIVEN** the pi settings lock is held by another process for longer than the retry budget
- **WHEN** a client writes the pi settings
- **THEN** the response SHALL be `503`
- **AND** the file SHALL be byte-identical to before

#### Scenario: Waiting for the lock does not block other requests
- **GIVEN** the pi settings lock is held by another process for the whole retry budget
- **WHEN** a client writes the pi settings and, while that write waits, issues another dashboard request
- **THEN** the other request SHALL be answered in under 50 ms
- **AND** the waiting write SHALL then return `503`

#### Scenario: Retry editor reports a held lock
- **GIVEN** the pi settings lock is held for longer than the retry budget
- **WHEN** a client saves a retry policy
- **THEN** the response SHALL be `503` and nothing SHALL be written

#### Scenario: First write creates the file under the lock
- **GIVEN** `~/.pi/agent/settings.json` does not exist and the client holds token `"absent"`
- **WHEN** the client patches `steeringMode = "all"`
- **THEN** the file SHALL be created containing `steeringMode: "all"`

#### Scenario: Absent token against a now-existing file conflicts
- **GIVEN** the client holds token `"absent"` and another process then creates the file
- **WHEN** the client writes
- **THEN** the response SHALL be `409`

#### Scenario: Symlinked settings file stays a symlink
- **GIVEN** `~/.pi/agent/settings.json` is a symbolic link to another file
- **WHEN** a client patches `steeringMode = "all"`
- **THEN** `~/.pi/agent/settings.json` SHALL still be a symbolic link
- **AND** the link target SHALL contain `steeringMode: "all"`

#### Scenario: Symlinked settings file is locked on the link path
- **GIVEN** `~/.pi/agent/settings.json` is a symbolic link
- **AND** another process holds the lock on the `~/.pi/agent/settings.json` path for longer than the retry budget
- **WHEN** a client writes the pi settings
- **THEN** the response SHALL be `503` and the link target SHALL be byte-identical to before

#### Scenario: A failed replacement leaves the old file intact
- **WHEN** writing the replacement content fails before it is moved into place
- **THEN** `~/.pi/agent/settings.json` SHALL be byte-identical to before
- **AND** the response SHALL report the failure

### Requirement: Successful writes apply to running sessions
After a successful typed or raw write the dashboard SHALL request a reload for every connected pi
session through the shared reload queue, without waiting for any reload to finish. It SHALL return the number of sessions whose reload was started (`reloadedSessions`) and the number deferred because they were busy (`deferredSessions`); a deferred session is reloaded once it is idle. A rejected write SHALL reload nothing.

#### Scenario: Save reloads connected sessions
- **GIVEN** two connected pi sessions
- **WHEN** a typed patch succeeds
- **THEN** both sessions SHALL receive a reload and the response SHALL report `reloadedSessions = 2` and `deferredSessions = 0`

#### Scenario: Save while one session runs a flow
- **GIVEN** two connected pi sessions, one of them running a flow
- **WHEN** a typed patch succeeds
- **THEN** the response SHALL report `reloadedSessions = 1` and `deferredSessions = 1`
- **AND** the busy session SHALL be reloaded once its flow has ended

#### Scenario: Rejected write reloads nothing
- **WHEN** a write is rejected with `400`, `409`, `413`, or `503`
- **THEN** no session SHALL receive a reload

### Requirement: Explicit drift repair for the default model
The dashboard SHALL expose an action that writes pi's `defaultProvider`/`defaultModel` and
`defaultThinkingLevel` from the CURRENT dashboard `defaultModel`/`defaultThinkingLevel`, applying the same
rules as the save-time mirror (empty value leaves pi untouched; a model with no `/` is skipped; a role ref
`@<role>[:<level>]` is expanded through the server alias service `model.aliases` (see `model-ref-aliases`)
and skipped with reason `unresolved-role` when it does not resolve or no alias provider is registered; an
unparseable pi file is never overwritten). The dashboard SHALL NOT read the role map itself. It SHALL NOT
reload sessions. A dashboard value derives a pi value only when it is non-empty and, for the model, contains
`/` or is a role ref that resolves to a `provider/id`. For a role ref, the derived thinking level SHALL follow
the save-time mirror's precedence (non-empty `defaultThinkingLevel`, else ref suffix, else role-assigned level
carried by the expansion, else none). The pi settings section SHALL offer this action only when at least one
derived value exists and differs from pi's value.

#### Scenario: Pre-existing drift is repaired
- **GIVEN** the dashboard `defaultModel` is `anthropic/claude-opus-5-5` and pi's `defaultModel` is `claude-opus-5`
- **WHEN** the user triggers "Apply dashboard default to pi"
- **THEN** pi's `defaultProvider` SHALL be `"anthropic"` and `defaultModel` SHALL be `"claude-opus-5-5"`

#### Scenario: Empty or separator-less dashboard value is never drift
- **GIVEN** the dashboard `defaultModel` is empty or is a concrete value (not starting with `@`) with no `/`, and its thinking level is empty
- **WHEN** the pi settings section renders
- **THEN** the drift-repair action SHALL NOT be shown, whatever pi's values are

#### Scenario: No action offered without drift
- **GIVEN** pi's default keys equal the values derived from the dashboard config
- **WHEN** the pi settings section renders
- **THEN** the drift-repair action SHALL NOT be shown

#### Scenario: Role default drift compares the resolved model
- **GIVEN** the dashboard `defaultModel` is `@planning`, `planning` resolves to `proxy/cc/claude-sonnet-5-5`, and pi's `defaultProvider`/`defaultModel` are `anthropic`/`claude-sonnet-5-5`
- **WHEN** the pi settings section renders
- **THEN** the drift-repair action SHALL be shown
- **AND** triggering it SHALL set pi's `defaultProvider` to `"proxy"` and `defaultModel` to `"cc/claude-sonnet-5-5"`

#### Scenario: Unresolved role default is never drift
- **GIVEN** the dashboard `defaultModel` is `@validate`, `validate` has no model in the current role map, and the thinking level is empty
- **WHEN** the pi settings section renders
- **THEN** the drift-repair action SHALL NOT be shown

#### Scenario: Alias default without a provider is never drift
- **GIVEN** the dashboard `defaultModel` is `@planning`, no alias provider is registered (roles plugin disabled), and the thinking level is empty
- **WHEN** the pi settings section renders
- **THEN** the drift-repair action SHALL NOT be shown
- **AND** a mirror of that value SHALL report `skipped: "unresolved-role"` and leave pi's file untouched

### Requirement: Form rows for every typed key
Form mode SHALL render one row per typed-patch key, grouped into the categories Model and thinking, Interaction, Tools, Sessions and context, Terminal and display, Network, Shell, Resources, and Updates and privacy. Each row SHALL show a label, a `?` help holding the hint, the dotted key and pi's default, and a control. Boolean and enum keys SHALL use a select whose first option "Default (<pi default>)" leaves the key unset; text and number keys left empty stay unset. A stored value outside the known options SHALL be shown as an extra, selected option and SHALL NOT be changed unless the user changes it. A row edited in the unsaved draft SHALL show a "Changed" pill (text, not only colour). An integer outside its range SHALL show an inline error tied to the control as soon as it is entered. A stored string on `httpIdleTimeoutMs` or `websocketConnectTimeoutMs` that pi parses as disabled (`"disabled"`, trimmed, case-insensitive) SHALL show as `0`; any other stored string on those keys SHALL show as an empty number input with no extra text. Either SHALL be kept as stored, SHALL NOT be rewritten unless the user edits that row, and SHALL NOT block saving other rows. A Save attempted while any field error remains SHALL fail with those errors, write nothing, and keep the draft dirty.

#### Scenario: Unset key shows pi's default
- **GIVEN** the file does not contain `compaction.reserveTokens`
- **WHEN** Form mode renders
- **THEN** the row SHALL show pi's default `16384` and SHALL NOT show the "Changed" pill

#### Scenario: Reset returns a key to unset
- **GIVEN** the file contains `theme: "dark"`
- **WHEN** the user picks the "Default (…)" option on the Terminal theme row and saves
- **THEN** the typed patch SHALL send `theme = null`

#### Scenario: Unknown stored enum value is preserved
- **GIVEN** the file contains `transport: "quic"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the transport row SHALL show `quic` as selected
- **AND** the patch SHALL NOT contain `transport`

#### Scenario: Range error blocks Save
- **WHEN** the user enters `25` for Autocomplete entries
- **THEN** the row SHALL show an error naming the 3 to 20 range
- **AND** the Save bar's Save SHALL send no request and keep the page dirty

#### Scenario: Retry is a link, not a second editor
- **WHEN** Form mode renders the Network category
- **THEN** it SHALL show a Retry row linking to the Retry editor and SHALL NOT render retry inputs

#### Scenario: Stored disabled timeout is shown as 0 and preserved
- **GIVEN** the file contains `httpIdleTimeoutMs: "disabled"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the HTTP idle timeout row SHALL show `0`, not pi's default
- **AND** the patch SHALL NOT contain `httpIdleTimeoutMs`

#### Scenario: Disabled spellings show as 0 and other stored strings do not block Save
- **GIVEN** the file contains `httpIdleTimeoutMs: " Disabled "` and `websocketConnectTimeoutMs: "soon"`
- **WHEN** Form mode renders and the user saves after editing an unrelated key
- **THEN** the HTTP idle timeout row SHALL show `0`
- **AND** the save SHALL succeed, and the patch SHALL contain neither `httpIdleTimeoutMs` nor `websocketConnectTimeoutMs`

#### Scenario: Non-numeric stored timeout string shows an empty input
- **GIVEN** the file contains `websocketConnectTimeoutMs: "soon"`
- **WHEN** Form mode renders
- **THEN** the WebSocket connect timeout row SHALL show an empty number input with no field error or extra text
- **AND** the file SHALL still hold `"soon"` until the user edits that row

#### Scenario: Changed pill marks draft edits only
- **GIVEN** the file contains `cacheWarming: "idle"`
- **WHEN** Form mode renders
- **THEN** the Cache warming row SHALL show `idle` selected and no "Changed" pill
- **AND** after the user picks `streaming` the row SHALL show "Changed"

### Requirement: Filtering the settings page
Form mode SHALL provide a text filter that matches a row's label, dotted key, or hint case-insensitively, a "Set or changed only" toggle that shows only keys set in the file or changed in the draft (a `notices.*` key filled from a stored boolean `showCacheMissNotices` counts as set), and a jump link per visible category. Categories with no matching rows SHALL be hidden, each category heading SHALL show its matching and total row counts while a filter is active, and no match SHALL show a message naming the query.

#### Scenario: Filter by key
- **WHEN** the user types `terminal.images` in the filter
- **THEN** only the Image protocol row SHALL be visible, under Terminal and display

#### Scenario: Changed-only toggle
- **GIVEN** the file contains only `theme` and `enabledModels` among the typed keys
- **WHEN** the user enables the changed-only toggle
- **THEN** only the Terminal theme and Model cycling scope rows SHALL be visible

#### Scenario: No match
- **WHEN** the user types `zzz`
- **THEN** every category SHALL be hidden and a message SHALL name `zzz`

### Requirement: Model cycling scope editor
The `enabledModels` row SHALL offer a choice between "All models", which leaves the key unset, and "Selected only". In "Selected only" it SHALL list every provider of the model catalogue, including providers without credentials, with a provider-level toggle and per-model toggles, plus free-text glob patterns. Selecting a whole provider SHALL save `<provider>/*`, or explicit picks of all its catalogue models when any of its model ids contains `/` (which `*` does not match); a single model SHALL save `<provider>/<modelId>`; a pattern SHALL be saved verbatim. A model covered by a pattern SHALL show as selected and not individually toggleable. Deselecting one model of a whole-selected provider SHALL replace `<provider>/*` with explicit picks of that provider's other catalogue models. The editor SHALL show how many catalogue models are in scope, SHALL preview the array that will be saved, SHALL state that the setting does not restrict roles or subagents, and SHALL note that pi adds the current default model to the list when it is missing. If the model catalogue cannot be loaded, the editor SHALL show a notice, offer no toggles, and leave `enabledModels` out of every patch. Loading an existing `enabledModels` SHALL map `<provider>/*` entries to provider toggles, `<provider>/<modelId>` entries whose full id exists in the catalogue, or that exist after removing a trailing `:<thinking level>` suffix (which is kept on save), to model toggles, and every other entry to a pattern, so a load-then-save without user edits writes the same set of entries. "Selected only" with no provider, model or pattern selected SHALL NOT be saved, because pi treats an empty list as all models: Save SHALL fail with an error asking for at least one selection. A stored empty array loads as "All models", and nothing is sent for it unless the user changes the scope.

#### Scenario: Provider toggle saves a provider glob
- **GIVEN** "Selected only" is chosen and nothing is selected
- **WHEN** the user toggles provider `anthropic` on and saves
- **THEN** the patch SHALL set `enabledModels` to `["anthropic/*"]`

#### Scenario: Single model pick
- **WHEN** the user toggles only `opencode-go/muse-spark-1.3-contributor` and saves
- **THEN** the patch SHALL set `enabledModels` to `["opencode-go/muse-spark-1.3-contributor"]`

#### Scenario: Round trip preserves unknown entries
- **GIVEN** the file contains `enabledModels: ["openrouter/*", "*sonnet*", "anthropic/claude-opus-5-5"]`
- **WHEN** the page loads and the user saves after editing an unrelated key
- **THEN** the patch SHALL NOT contain `enabledModels`
- **AND** the editor SHALL show `openrouter/*` and `*sonnet*` as patterns and `claude-opus-5-5` as a selected model

#### Scenario: Empty selection cannot be saved
- **GIVEN** "Selected only" is chosen and every selection is cleared
- **WHEN** the user presses Save
- **THEN** no request SHALL be sent and the editor SHALL show an error asking for at least one selection

#### Scenario: Thinking-level suffix round-trips
- **GIVEN** the file contains `enabledModels: ["anthropic/claude-opus-5-5:high"]`
- **WHEN** the page loads
- **THEN** `claude-opus-5-5` SHALL show as selected
- **AND** saving after an unrelated edit SHALL NOT change `enabledModels`

#### Scenario: Deselecting one model of a whole provider
- **GIVEN** the file contains `enabledModels: ["deepseek/*"]` and the catalogue lists `deepseek/deepseek-flash` and `deepseek/deepseek-v4-pro`
- **WHEN** the user deselects `deepseek-flash` and saves
- **THEN** the patch SHALL set `enabledModels` to `["deepseek/deepseek-v4-pro"]`

#### Scenario: Catalogue unavailable
- **GIVEN** the model catalogue request fails
- **WHEN** the user saves after editing an unrelated key
- **THEN** the patch SHALL NOT contain `enabledModels`

#### Scenario: All models clears the key
- **GIVEN** the file contains `enabledModels`
- **WHEN** the user chooses "All models" and saves
- **THEN** the patch SHALL send `enabledModels = null`

### Requirement: Available pi themes are listed
The settings read response SHALL include the theme names pi can resolve: the built-in `system`, `dark` and `light`, plus the themes pi resolves from its global theme paths and installed packages. A theme's name is the `name` declared in its file, falling back to the file name without extension when the file declares none. The Terminal theme control SHALL offer those names and SHALL also accept a typed custom value, including pi's `light/dark` pair form. A stored value that is not in the list SHALL be shown as selected. If theme discovery fails, the read SHALL still succeed with the built-in names only.

#### Scenario: Package theme is offered
- **GIVEN** an installed pi package contributes a theme named `nord`
- **WHEN** the page loads
- **THEN** the Terminal theme control SHALL offer `nord`

#### Scenario: Unknown stored theme stays selected
- **GIVEN** the file contains `theme: "my-theme"` and no resolved theme has that name
- **WHEN** the page loads
- **THEN** the control SHALL show `my-theme` as selected

### Requirement: Notices rows mirror pi's legacy-notices migration
Form mode SHALL show each `notices.*` row with the value pi derives from the global file: the stored `notices` leaf (a present key, even `null`, which pi treats as off), else a boolean `showCacheMissNotices`, else `false`. A typed patch that touches `notices` while the file holds `showCacheMissNotices` SHALL apply pi's migration (unset leaves from a boolean legacy value; legacy key deleted) before the patch, in one locked write. The dashboard SHALL reject `showCacheMissNotices` and `enableInstallTelemetry` in a typed patch with `400`.

#### Scenario: Legacy value is shown as set
- **GIVEN** the global file contains `showCacheMissNotices: true` and no `notices`
- **WHEN** Form mode renders
- **THEN** all four `notices.*` rows SHALL show `true` with the Changed marker
- **AND** the changed-only toggle SHALL keep the four rows visible

#### Scenario: Notices rows are grouped and explain a derived value
- **GIVEN** the global file contains `showCacheMissNotices: true` and no `notices`
- **WHEN** Form mode renders the Model and thinking category
- **THEN** the four `notices.*` rows SHALL appear together under a "Notices" sub-heading, labelled Cache misses, Cache warming, Compaction costs and Reasoning drops
- **AND** each row's hint SHALL state that its value comes from the older `showCacheMissNotices` setting
- **AND** a row whose `notices` leaf is stored SHALL show only pi's hint

#### Scenario: Existing notices leaf wins over the legacy value
- **GIVEN** the global file contains `showCacheMissNotices: true` and `notices: { cacheWarming: false }`
- **WHEN** Form mode renders
- **THEN** the Cache warming notices row SHALL show `false` and the other three rows SHALL show `true`

#### Scenario: Editing one notice materialises the migration
- **GIVEN** the global file contains `showCacheMissNotices: true` and no `notices`
- **WHEN** the user saves `notices.cacheMisses = false`
- **THEN** the file SHALL contain `notices: { cacheMisses: false, cacheWarming: true, compactionCosts: true, reasoningDrops: true }`
- **AND** the file SHALL NOT contain `showCacheMissNotices`

#### Scenario: Resetting a legacy-derived notice returns it to pi's default
- **GIVEN** the global file contains `showCacheMissNotices: true` and no `notices`
- **WHEN** the user resets the Cache misses row and saves
- **THEN** the file SHALL contain `notices: { cacheWarming: true, compactionCosts: true, reasoningDrops: true }` and no `showCacheMissNotices`
- **AND** after reload the Cache misses row SHALL show pi's default `false` without the Changed marker

#### Scenario: Non-boolean legacy value is dropped, not applied
- **GIVEN** the global file contains `showCacheMissNotices: "yes"`
- **WHEN** Form mode renders and the user then saves `notices.cacheMisses = true`
- **THEN** the rows SHALL first show pi's default `false`
- **AND** the file SHALL then contain `notices: { cacheMisses: true }` and no `showCacheMissNotices`

#### Scenario: Removed keys are not form fields
- **WHEN** a typed patch sets `showCacheMissNotices` or `enableInstallTelemetry`
- **THEN** the dashboard SHALL reject it with `400` naming the key and SHALL NOT write the file

#### Scenario: Unrelated writes leave legacy keys alone
- **GIVEN** the global file contains `enableInstallTelemetry: false` and `showCacheMissNotices: true`
- **WHEN** the user saves an unrelated form key
- **THEN** the dashboard's write SHALL keep both keys unchanged

### Requirement: Updates and privacy states that attribution headers are always sent
Form mode SHALL show a non-interactive info line in the Updates and privacy category. It SHALL state that pi 1.7 removed install telemetry and always sends provider attribution headers, and that no setting turns them off. The line SHALL carry text and an icon, not colour alone. It SHALL replace the removed Install telemetry row.

#### Scenario: Info line replaces the telemetry row
- **GIVEN** the global file contains `enableInstallTelemetry: false`
- **WHEN** Form mode renders Updates and privacy
- **THEN** no Install telemetry row SHALL render
- **AND** the info line SHALL render with no control and SHALL NOT change the file

### Requirement: pi page under System

Settings › System › pi (page id `pi`; the old page id `pi-settings` redirects) SHALL edit pi's global settings file. Its header SHALL read "pi" with one sentence naming `~/.pi/agent/settings.json`. The page SHALL show, in order: the Pi runtime card, a one-line notice when provider keys still sit in pi's file ("N provider keys still sit in pi's file. Move them to Providers." with "Review and clean up"), then the tabs Form and JSON. The Sessions page SHALL NOT contain a pi settings section.

#### Scenario: Page replaces the Sessions section
- **WHEN** the user opens Settings
- **THEN** the System group SHALL contain a `pi` entry
- **AND** the Sessions page SHALL NOT contain a pi settings section

#### Scenario: Old page id redirects
- **WHEN** the user opens `/settings/pi-settings`
- **THEN** Settings SHALL show System › pi

### Requirement: pi page saves through the Save bar

Form and JSON edits SHALL mark the page dirty and join the Save bar ("N unsaved changes · Discard · Save") and the unsaved-changes guard; the page SHALL NOT render its own Save button. Switching between the Form and JSON tabs SHALL NOT ask and SHALL NOT discard unsaved edits. The JSON tab SHALL show unsaved Form edits. One Save SHALL write both tabs' edits (one request). When both tabs changed the same key, the last-edited tab SHALL win and a notice SHALL say so.

#### Scenario: Form edit commits through unified Save
- **WHEN** the user changes Steering mode in the Form tab and presses Save in the Save bar
- **THEN** exactly one request, the typed patch, SHALL be sent and, on success, the page SHALL no longer be dirty

#### Scenario: Switching tabs keeps unsaved edits
- **GIVEN** an unsaved edit in the Form tab
- **WHEN** the user selects the JSON tab and back
- **THEN** no prompt SHALL appear
- **AND** the Save bar SHALL still count the edit

#### Scenario: JSON tab shows Form edits
- **GIVEN** the user set Steering mode in the Form tab and did not save
- **WHEN** the user selects the JSON tab
- **THEN** the JSON draft SHALL hold the new Steering mode value

#### Scenario: Last-edited tab wins a conflict
- **GIVEN** the user changed a key in the Form tab, then changed the same key to another value in the JSON tab
- **WHEN** the user presses Save in the Save bar
- **THEN** the JSON value SHALL be written in the one raw write with the other edits
- **AND** a notice SHALL say the JSON tab's value was used

### Requirement: pi page Save sends one request

One Save on the pi page SHALL send exactly one request: when the JSON tab is dirty, one raw write of the JSON draft (which already includes the Form edits); otherwise the typed PATCH. A failed Save SHALL keep the draft and show the error.

#### Scenario: Dirty JSON tab saves with one raw write
- **GIVEN** the user changed Steering mode in the Form tab and `theme` in the JSON tab
- **WHEN** the user presses Save in the Save bar
- **THEN** exactly one raw write of the JSON draft SHALL be sent, holding both changes, and no typed patch SHALL be sent

#### Scenario: Failed Save keeps the draft
- **GIVEN** a dirty JSON tab
- **WHEN** the user presses Save and the write fails
- **THEN** the draft SHALL stay as it was, the page SHALL stay dirty and the error SHALL be shown

### Requirement: pi page shows failed writes

A `409` SHALL show a conflict notice with "Reload from disk" (which discards the draft) and SHALL NOT retry. A `400` SHALL show the per-field errors and keep the draft dirty. A `413` or `503` SHALL show as a failed commit and keep the draft dirty.

#### Scenario: Conflict offers reload, never silent overwrite
- **GIVEN** a save returns `409`
- **THEN** the page SHALL show a conflict notice with a "Reload from disk" action
- **AND** SHALL NOT retry the write automatically

### Requirement: pi page states what saving does

The page SHALL state that saving reloads running sessions, and that it edits the global file only while a project `<cwd>/.pi/settings.json` may override these values at runtime. In the JSON tab, a draft that changes a default-model key SHALL show a notice before saving that those keys are managed by the Default model control and will not be written.

#### Scenario: Editing a managed key in JSON mode is flagged before save
- **GIVEN** the user changes `defaultModel` in the JSON draft
- **THEN** the page SHALL show a notice that the key is managed by the Default model control and will not be written

### Requirement: Keys edited elsewhere show as link rows

Keys with their own editor SHALL render as link rows, not controls: the default-model keys (read-only value plus "Open in Models"), `retry.*` (Retry editor), `packages` and `extensions` (Add-ons), `skills` (Extend › Library › Skills).

#### Scenario: Default model row links to Models
- **WHEN** the Form tab renders Model and thinking
- **THEN** the Default model row SHALL show the current model read-only and "Open in Models"

### Requirement: Object and TUI-only keys open the JSON tab

The keys `modelThinkingLevels`, `compaction.modelOverrides`, `defaultTools`, `npmCommand`, `prompts`, `themes`, `tuiMode`, `fullscreenExitOutput`, `fullscreenScrollbar`, `fullscreenCopyOnSelect`, `fullscreenWheelScrollLines` and `outputPad` SHALL render as rows with no editable control whose action opens the JSON tab.

#### Scenario: Object key opens JSON
- **WHEN** the user activates the `defaultTools` row's action
- **THEN** the JSON tab SHALL open

### Requirement: Form tab Advanced holds managed and unlisted keys

A collapsed Advanced disclosure under the form SHALL hold "Sync defaults" and a read-only "Managed elsewhere" list of `dashboardPluginBridges`, `_dashboardManagedPackages`, `lastChangelogVersion` and `extensionChangelogVersions`. A stored key in no list, such as `selfUpdateCommand`, SHALL render no Form row; it is shown and edited only in the JSON tab.

#### Scenario: Managed keys stay read-only
- **WHEN** the user opens Advanced in the Form tab
- **THEN** `dashboardPluginBridges` SHALL be listed with no control

### Requirement: JSON editor fills the content height

The JSON editor SHALL fill the content height, at least 480 px, and scroll inside itself; on a phone it SHALL keep 480 px and its toolbar SHALL wrap. A click anywhere in the editor frame SHALL focus the editor so keys go to it, not the page. The editor SHALL show stored paths as stored, with no home-folder rewrite; the settings path label SHALL show `~/.pi/agent/settings.json` literally.

#### Scenario: Editor is not fixed at 320 px
- **WHEN** the JSON tab opens on a 900 px tall page
- **THEN** the editor SHALL be at least 480 px tall and reach the bottom of the content area

#### Scenario: Click in the frame focuses the editor
- **WHEN** the user clicks the empty area of the editor frame
- **THEN** the editor SHALL have keyboard focus

#### Scenario: Stored paths shown as stored
- **GIVEN** `packages` holds `/Users/dana/code/pi-agent-dashboard/packages/extension`
- **WHEN** the JSON tab renders
- **THEN** it SHALL show `/Users/dana/code/pi-agent-dashboard/packages/extension`
- **AND** saving SHALL write `/Users/dana/code/pi-agent-dashboard/packages/extension` unchanged

#### Scenario: Literal home path saved unchanged
- **GIVEN** the user types `~/code/my-ext` into `packages` in the JSON tab
- **WHEN** the user saves
- **THEN** the file SHALL hold `~/code/my-ext`, not an expanded path

### Requirement: JSON editor toolbar

Above the editor a toolbar SHALL offer: Format (pretty-prints; disabled while the JSON is invalid), Validate (status "Valid JSON" or "1 error: line L, column C"), a "Show defaults" checkbox that shows pi's built-in values in a read-only panel that is never saved, and Copy path (status "Copied ~/.pi/agent/settings.json").

#### Scenario: Validate reports the position
- **GIVEN** line 8 reads `  "defaultThinkingLevel": "medium"` with its trailing comma missing
- **WHEN** the user activates Validate
- **THEN** the toolbar status SHALL read "1 error: line 8, column 35"

#### Scenario: Show defaults is not saved
- **WHEN** the user checks "Show defaults"
- **THEN** a panel "pi's built-in values (read-only, not saved)" SHALL appear
- **AND** the Save bar SHALL NOT count it as a change

### Requirement: JSON errors are marked and listed

The editor SHALL validate as the user types. An error SHALL put a marker in the gutter at its line and list "line:col message" under the editor with "Go to line"; activating it SHALL focus the editor at that position. With no error the line under the editor SHALL read "Valid JSON. Save to apply." while dirty.

#### Scenario: Gutter marker and list
- **GIVEN** the JSON draft is missing a comma at line 8
- **THEN** line 8 SHALL show an error marker in the gutter
- **AND** the list SHALL show `8:35` with the message and "Go to line"

#### Scenario: Jump to the error
- **WHEN** the user activates "Go to line" on an error
- **THEN** the editor SHALL be focused with the cursor at that line and column

### Requirement: Invalid JSON blocks Save

While the JSON draft is invalid the Save bar SHALL show "Fix 1 JSON error to save (line L)" and its Save button SHALL be disabled; Discard SHALL stay available. Nothing SHALL be written. While the JSON tab holds invalid JSON, the Form tab SHALL be read-only and SHALL show the notice "Fix the JSON first".

#### Scenario: Validation errors keep the draft
- **GIVEN** the user enters invalid JSON in the JSON tab
- **THEN** the Save bar's Save SHALL be disabled with "Fix 1 JSON error to save (line 8)" for an error on line 8
- **AND** the page SHALL stay dirty and no request SHALL be sent

#### Scenario: Form is read-only while the JSON is invalid
- **GIVEN** the JSON tab holds invalid JSON
- **WHEN** the user switches to the Form tab
- **THEN** every Form control SHALL be read-only and the notice "Fix the JSON first" SHALL show
- **AND** the invalid JSON text SHALL be kept unchanged

### Requirement: The temporary settings file is never more readable than its owner
When a locked write replaces an existing settings file, the temporary file SHALL be created readable and writable by its owner only, before any content is in it. The replacement SHALL then have the permissions of the file it replaces. File modes do not apply on Windows.

#### Scenario: Temporary file is private
- **GIVEN** a settings file with mode `0644`
- **WHEN** a locked write replaces it
- **THEN** the temporary file SHALL have mode `0600` until the target's mode is applied
- **AND** the settings file SHALL have mode `0644` afterwards
