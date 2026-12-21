# pi-retry-settings Specification

## Purpose
TBD - created by archiving change retry-forever-with-stop-control. Update Purpose after archive.

## Requirements

### Requirement: Dashboard exposes pi's native retry policy as a GLOBAL editor

The dashboard SHALL expose pi's own retry policy as an editable settings surface on the Sessions
settings tab, covering ALL SEVEN native fields:

| Field | pi default |
|---|---|
| `retry.enabled` | `true` |
| `retry.maxRetries` | `3` |
| `retry.baseDelayMs` | `2000` |
| `retry.maxAgentDelayMs` | `60000` |
| `retry.provider.timeoutMs` | SDK default (absent) |
| `retry.provider.maxRetries` | `0` |
| `retry.provider.maxRetryDelayMs` | `60000` |

These values are pi's, not the dashboard's: the dashboard SHALL NOT maintain a parallel retry
policy, and SHALL NOT implement a retry loop of its own.

The editor SHALL be GLOBAL only. pi has no persisted per-session retry policy —
`AgentSession.setAutoRetryEnabled` delegates to `SettingsManager.setRetryEnabled`, which writes the
global file — so the surface SHALL NOT present a per-session or project-scoped editor.

#### Scenario: Surface reads the effective policy

- **WHEN** the retry settings surface is opened
- **THEN** it SHALL display the values currently in `~/.pi/agent/settings.json`
- **AND** where a key is absent it SHALL display pi's own default from the table above

#### Scenario: All six native fields are editable

- **WHEN** the retry settings surface is rendered
- **THEN** it SHALL offer a control for each of `retry.enabled`, `retry.maxRetries`,
  `retry.baseDelayMs`, `retry.provider.timeoutMs`, `retry.provider.maxRetries`,
  `retry.provider.maxRetryDelayMs`

#### Scenario: The agent delay cap is editable

- **WHEN** the retry settings surface is rendered
- **THEN** it SHALL also offer a control for `retry.maxAgentDelayMs`
- **AND** where the key is absent it SHALL display pi's default `60000` ms as `1` with the unit `min`

#### Scenario: No project-scope or per-session editor

- **WHEN** the retry settings surface is rendered
- **THEN** it SHALL NOT offer a project-scoped (`.pi/settings.json`) variant of any field
- **AND** it SHALL NOT offer a per-session retry control

#### Scenario: Defaults are pi's own until the user opts in

- **GIVEN** a dashboard installation whose user has never edited retry settings
- **THEN** no `retry` block SHALL have been written to `~/.pi/agent/settings.json`
- **AND** pi's behavior SHALL be unchanged from a dashboard-free install

#### Scenario: The invisible-wait consequence of the provider layer is disclosed

- **WHEN** the provider fields are rendered
- **THEN** the surface SHALL state that a wait taken inside the provider layer emits no event, so it
  renders as ordinary streaming with no attempt count or countdown

### Requirement: The editor lives on the Sessions tab and commits through the unified Save

The retry editor SHALL render on the **Sessions** settings tab, not Providers. Four of the seven
fields (`retry.enabled`, `retry.maxRetries`, `retry.baseDelayMs`, `retry.maxAgentDelayMs`) are turn-level rather than
provider-scoped, the policy's observable effect is on a session (waiting / attempt n / countdown /
Stop), and the sibling turn-lifecycle settings (`askUserPromptTimeoutSeconds`,
`spawnRegisterTimeoutMs`) already live there. The enclosing section SHALL be titled "Retry"; the
provider trio (`retry.provider.timeoutMs`, `retry.provider.maxRetries`,
`retry.provider.maxRetryDelayMs`) SHALL sit inside it under a collapsed Advanced disclosure labelled
"Provider request controls", not under its own subheading.

The editor SHALL NOT render a private Save button. It SHALL register as a draft source with the
panel's unified Save (see change: unify-settings-save-contract) so that a single Save commits every
dirty store, the nav rail shows a per-page dirty dot, and the leave guard offers Save / Discard /
Cancel. The registered `page` SHALL match the tab the section renders on. A commit that cannot
proceed SHALL reject rather than silently no-op, so the host keeps the source dirty and names it in
the partial-failure message instead of reporting a false success.

#### Scenario: Section renders exactly one heading

- **WHEN** the retry section is rendered inside its settings section
- **THEN** the title SHALL appear exactly once (the section provides it; the body SHALL NOT repeat it)

#### Scenario: Provider controls sit under Advanced

- **WHEN** the Retry section renders
- **THEN** the three provider fields SHALL be inside a collapsed Advanced disclosure labelled "Provider request controls"
- **AND** they SHALL be hidden until the user expands it

#### Scenario: No private Save button

- **WHEN** the retry settings surface is rendered
- **THEN** it SHALL NOT render its own Save control

#### Scenario: An edit marks the panel dirty on the Sessions page

- **GIVEN** the loaded policy is displayed
- **WHEN** the user changes any retry field
- **THEN** the source SHALL report dirty
- **AND** the unsaved-changes count SHALL include it
- **AND** the Sessions nav entry SHALL show a dirty dot

#### Scenario: The unified Save commits the retry policy

- **GIVEN** a dirty retry edit
- **WHEN** the user activates the panel's Save
- **THEN** the retry policy SHALL be written
- **AND** the source SHALL report clean afterwards

#### Scenario: Discard restores the loaded policy

- **GIVEN** a dirty retry edit
- **WHEN** the user discards
- **THEN** the fields SHALL return to the loaded values
- **AND** the source SHALL report clean

#### Scenario: A failed write keeps the source dirty

- **GIVEN** a dirty retry edit whose write will fail
- **WHEN** the unified Save runs
- **THEN** the commit SHALL reject
- **AND** the source SHALL remain dirty
- **AND** the panel SHALL name it among the failed sources rather than reporting success

#### Scenario: Invalid input rejects the commit

- **GIVEN** a field holding a value the validator rejects
- **WHEN** the unified Save runs
- **THEN** the commit SHALL reject
- **AND** nothing SHALL be written

### Requirement: Saving writes a merge-preserving global settings block

Saving SHALL write into the GLOBAL `~/.pi/agent/settings.json`. The write SHALL preserve the value of
every unrelated key, including keys the dashboard does not know about; whitespace, key order, and a
leading byte-order mark are not preserved (the file is re-serialised as 2-space-indented JSON). The
project-scoped `.pi/settings.json` SHALL NEVER be written. When the existing file cannot be parsed as
JSON, the save SHALL be rejected and the file SHALL be left byte-identical — a retry policy SHALL NEVER
be written over an empty object in place of unreadable content.

#### Scenario: Unrelated keys survive the write byte-identically

- **GIVEN** `~/.pi/agent/settings.json` contains `packages`, `extensions`, and
  `dashboardPluginBridges` keys
- **WHEN** the user saves a retry policy
- **THEN** the file SHALL contain the new `retry` block
- **AND** `packages`, `extensions`, and `dashboardPluginBridges` SHALL be deep-equal to their
  prior values

#### Scenario: Unknown keys inside the retry block survive

- **GIVEN** the file contains `retry.someFutureKnob`
- **WHEN** the user saves the six known fields
- **THEN** `retry.someFutureKnob` SHALL remain unchanged

#### Scenario: Project settings are never written

- **WHEN** any retry policy is saved
- **THEN** `<cwd>/.pi/settings.json` SHALL NOT be created or modified

#### Scenario: Unparseable settings file is not overwritten

- **GIVEN** `~/.pi/agent/settings.json` contains truncated JSON
- **WHEN** the user saves a retry policy
- **THEN** the save SHALL be rejected with a parse error
- **AND** the file SHALL be byte-identical to before
- **AND** no session SHALL be reloaded

### Requirement: Values are validated before they are written

The surface SHALL reject values pi cannot use. An invalid value SHALL NOT be written.

- `enabled` — boolean.
- `maxRetries` — non-negative integer.
- `baseDelayMs` — positive integer.
- `maxAgentDelayMs` — non-negative integer.
- `provider.timeoutMs` — positive integer, or absent (meaning "SDK default").
- `provider.maxRetries` — non-negative integer.
- `provider.maxRetryDelayMs` — non-negative integer; `0` disables pi's server-requested-delay limit.

#### Scenario: Invalid value is rejected

- **WHEN** the user submits `maxRetries: -1` or `baseDelayMs: 0`
- **THEN** the value SHALL NOT be written to the settings file
- **AND** the surface SHALL report the reason

#### Scenario: Provider fields validate independently

- **WHEN** the user submits `provider.maxRetryDelayMs: -5`
- **THEN** nothing SHALL be written
- **AND** the surface SHALL report the offending field

#### Scenario: An absent provider timeout is permitted

- **WHEN** `provider.timeoutMs` is left empty
- **THEN** the save SHALL succeed
- **AND** the key SHALL be omitted rather than written as `0` or `null`

#### Scenario: Large attempt counts are permitted, not capped

- **WHEN** the user submits `maxRetries: 100`
- **THEN** the value SHALL be accepted and written, because pi imposes no clamp on it
- **AND** the surface SHALL NOT impose a maximum of its own

#### Scenario: A long tail is warned about, not refused

- **WHEN** the entered values yield more than ~20 attempts
- **THEN** the surface SHALL show a non-blocking warning carrying the computed total wait
- **AND** the value SHALL remain saveable

#### Scenario: Retry can be disabled entirely

- **WHEN** the user turns `retry.enabled` off and saves
- **THEN** `retry.enabled: false` SHALL be written
- **AND** the agent-level attempt-count, base-delay and delay-cap controls SHALL be shown as inactive, because
  pi ignores them when retry is disabled

#### Scenario: Invalid delay cap is rejected

- **WHEN** the user submits `maxAgentDelayMs: -1` or `maxAgentDelayMs: 1.5`
- **THEN** nothing SHALL be written
- **AND** the surface SHALL report the offending field

### Requirement: Saving applies the policy to running sessions

Because pi reads its settings once, at session construction, a settings write alone SHALL NOT be
treated as applied. On a successful save the dashboard SHALL request a reload for every connected session: idle sessions are reloaded at once, and busy sessions (see `headless-reload`) once they are idle, so a running turn, flow or background subagent is never interrupted.

#### Scenario: Connected sessions are reloaded on save

- **GIVEN** three sessions are connected to the dashboard
- **WHEN** the user saves a new retry policy
- **THEN** the dashboard SHALL request a reload for each of the three sessions

#### Scenario: A busy session gets the policy once idle
- **GIVEN** one of the connected sessions is in a retry backoff
- **WHEN** the user saves a new retry policy
- **THEN** that session SHALL NOT be reloaded during the backoff
- **AND** SHALL be reloaded once its run has settled

#### Scenario: A failed write does not reload anything

- **GIVEN** the settings file cannot be written (permissions, invalid JSON on disk)
- **WHEN** the user saves
- **THEN** no session SHALL be reloaded
- **AND** the surface SHALL report the failure

#### Scenario: Global scope is disclosed

- **WHEN** the retry settings surface is rendered
- **THEN** the Retry section help SHALL state that the policy is global, also affects pi sessions
  started outside the dashboard, and that saving reloads connected sessions
- **AND** the section body SHALL show no separate scope note (no `data-testid="retry-scope-note"`)

### Requirement: The delay curve is disclosed, not hidden

Because pi's agent-level delay is `min(baseDelayMs · 2^(attempt-1), maxAgentDelayMs)`, the surface SHALL
show the consequence of the chosen values — computed with that same capped formula — rather than
leaving the user to discover either a long tail or a silently clamped base delay. The schedule and
the cap SHALL be stated in ONE muted summary line (`data-testid="retry-summary"`) under the Tries / First wait / Longest wait fields,
in readable units: "Gives up after about <total> · waits double from <first wait>", followed by
", capped at <longest wait> from try <n>" only when the cap applies. The surface SHALL NOT render a
separate schedule box or a separate cap notice: the test ids `retry-schedule-preview`,
`retry-schedule-total` and `retry-cap-notice` are retired, and `retry-scope-note` is retired with
the scope note (see "Saving applies the policy to running sessions"). Every other retry test id
(for example `retry-longtail-warning`, `retry-provider-note`, `retry-error`, the input ids) SHALL stay.

#### Scenario: Surface previews the resulting schedule

- **WHEN** `maxRetries: 8` and `baseDelayMs: 2000` are entered
- **THEN** the summary line SHALL show the total time before the turn finally fails and that waits
  double from `2 s`

#### Scenario: Preview applies the cap

- **WHEN** `maxRetries: 11`, `baseDelayMs: 2700` and `maxAgentDelayMs: 60000` are entered
- **THEN** the total wait SHALL be the sum of the capped delays, not of the uncapped `2^n` curve
- **AND** the summary line SHALL state a cap of `1 min`

#### Scenario: Clamping is disclosed

- **GIVEN** `maxRetries: 18`, `baseDelayMs: 901` and `maxAgentDelayMs: 3000000`
- **WHEN** the Retry section renders
- **THEN** one muted line SHALL read "Gives up after about 6 h · waits double from 0.901 s, capped at 50 min from try 13"
- **AND** no separate schedule box or cap notice SHALL render (no `retry-schedule-preview`, `retry-schedule-total` or `retry-cap-notice`)
- **AND** that line SHALL carry `data-testid="retry-summary"`

#### Scenario: No clamping, no notice

- **GIVEN** every attempt's uncapped delay is at or below `maxAgentDelayMs`
- **WHEN** the summary line is rendered
- **THEN** it SHALL NOT contain the "capped at" clause

### Requirement: Retry saves coordinate with pi's settings lock

A retry save SHALL take the same advisory file lock pi takes when it writes `~/.pi/agent/settings.json`,
SHALL re-read the file while holding it, and SHALL replace the file atomically. When the lock cannot be
acquired within pi's own retry budget the save SHALL be rejected with `503`, nothing SHALL be written,
and no session SHALL be reloaded. The editor SHALL treat `503` like any failed commit: the source stays
dirty and the failure is shown.

#### Scenario: Held lock rejects the save

- **GIVEN** the pi settings lock is held by another process for longer than the retry budget
- **WHEN** the user saves a retry policy
- **THEN** the response SHALL be `503`
- **AND** the file SHALL be byte-identical to before
- **AND** no session SHALL be reloaded
- **AND** the Retry section SHALL remain dirty

### Requirement: Retry waits are shown and entered in readable units

Every retry wait field SHALL show and accept its value in `s` or `min`, unit beside the input, never raw ms. A wait SHALL be shown in `min` when its stored milliseconds are a whole number of minutes, otherwise in `s` with the decimals needed to show the stored ms exactly (`901` → `0.901 s`). An entry SHALL become integer ms, rounding half up: `s` takes at most 3 decimals (× 1000), `min` is × 60000. The stored keys are unchanged; an unedited field SHALL never be re-quantised or rewritten.

#### Scenario: Stored milliseconds display in minutes

- **GIVEN** `retry.maxAgentDelayMs` is `3000000`
- **WHEN** the Retry section renders
- **THEN** the Longest wait field SHALL show `50` with the unit `min`
- **AND** no field SHALL show the text `3000000`

#### Scenario: A value that is not whole minutes displays in seconds

- **GIVEN** `retry.baseDelayMs` is `2000` and `retry.provider.maxRetryDelayMs` is `60000`
- **WHEN** the Retry section renders
- **THEN** First wait SHALL show `2` with the unit `s`
- **AND** the provider wait SHALL show `1` with the unit `min`

#### Scenario: An entry in seconds is stored in milliseconds

- **WHEN** the user enters `0.9` in First wait and saves
- **THEN** `retry.baseDelayMs` SHALL be written as `900`

#### Scenario: Seconds with more than 3 decimals are rejected

- **WHEN** the user enters `0.9015` in First wait
- **THEN** the field SHALL show a validation error and Save SHALL write nothing

#### Scenario: Minutes round half up to whole milliseconds

- **WHEN** the user enters `0.00001` in Longest wait with the unit `min` (0.6 ms) and saves
- **THEN** `retry.maxAgentDelayMs` SHALL be written as `1`

#### Scenario: An unedited field keeps its stored value

- **GIVEN** `retry.baseDelayMs` is `901` and the First wait field shows `0.901` with the unit `s`
- **WHEN** the user changes only Tries and saves
- **THEN** `retry.baseDelayMs` SHALL remain `901`

### Requirement: Tries, First wait and Longest wait share one line

The agent-level retry controls SHALL render as three labelled fields, "Tries", "First wait" and "Longest wait", side by side on one line under the "Retry when the provider fails" switch, instead of one indented row each. They MAY wrap only when the content column is narrower than the three fields.

#### Scenario: Three fields on one line

- **WHEN** the Retry section renders at desktop width
- **THEN** the fields "Tries", "First wait" and "Longest wait" SHALL share one line
- **AND** each field SHALL carry its own visible label
