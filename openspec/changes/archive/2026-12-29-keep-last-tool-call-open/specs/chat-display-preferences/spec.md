## ADDED Requirements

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

## MODIFIED Requirements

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
