## MODIFIED Requirements

### Requirement: Context ring SHALL show context-window usage in the header

The header SHALL show context-window usage as a ring fed by the per-session context usage that fed the former header bar. On desktop the ring SHALL be a button at least 32 px tall that opens the context breakdown popover, with an accessible name of the form `Context <percent>% used, <used> of <window> tokens — show breakdown`; its arc graphic SHALL be `aria-hidden`, because a meter inside a button is not exposed to assistive technology. The ring SHALL show the percentage as text on desktop and show `<used> of <window> tokens` in its tooltip. It SHALL render nothing when usage is unknown. The `contextUsageBar` preference SHALL gate it on desktop and mobile, as it gates the session card bar.

#### Scenario: Ring shows usage
- **GIVEN** a session using 127,000 of 1,000,000 context tokens
- **WHEN** the desktop header renders
- **THEN** the ring shows `13%` and its accessible name reads `Context 13% used, 127.0k of 1.0M tokens — show breakdown`
- **AND** its tooltip reads `127.0k of 1.0M tokens`

#### Scenario: Desktop ring opens the breakdown
- **GIVEN** a desktop header with a ring at 13%
- **WHEN** the user activates the ring with a click or Enter
- **THEN** a non-modal popover (`role="dialog"`, `aria-modal="false"`) opens reading `13% · 127.0k of 1.0M tokens`
- **AND** Escape closes it and returns focus to the ring
- **AND** an outside click closes it and leaves focus where the user clicked

#### Scenario: Ring goes critical
- **GIVEN** a session at 95% context usage
- **WHEN** the header renders
- **THEN** the ring arc uses `--accent-red-text` and the text reads `95%`

#### Scenario: Tier boundaries follow the shown percentage
- **GIVEN** usage that rounds to 30%, 31%, 50%, 51%, 70%, 71%, 90% and 91%
- **WHEN** the ring renders
- **THEN** the arc is neutral, blue, blue, green, green, orange, orange and red respectively

#### Scenario: Usage above the window
- **GIVEN** a session using 1,020,000 tokens of a 1,000,000-token window
- **WHEN** the header renders
- **THEN** the ring shows `100%` with the red arc and its accessible name starts with `Context 100% used`
- **AND** its tooltip reads `1.02M of 1.0M tokens`

#### Scenario: Ring warns near capacity
- **GIVEN** a session at 85% context usage
- **WHEN** the header renders
- **THEN** the ring arc uses `--accent-orange-text` and the text still reads `85%`

#### Scenario: Ring hidden when usage is unknown
- **GIVEN** a session with no context-window size
- **WHEN** the header renders
- **THEN** no ring renders

#### Scenario: Preference hides the ring
- **GIVEN** the effective `contextUsageBar` preference is off for the session
- **WHEN** the header renders
- **THEN** no ring renders

### Requirement: Mobile context ring SHALL open a usage popover

Tapping the mobile ring button SHALL open a non-modal popover (`role="dialog"`, `aria-modal="false"`, an `aria-label`) reading `<percent>% · <used> of <window> tokens`, followed by ` · <cost>` only when the session cost is above zero, and below it the context breakdown defined by the `context-breakdown-view` capability. Its `Details` action SHALL close the popover and open the breakdown as a full-screen sheet. An outside tap or Escape SHALL close the popover and return focus to the ring button.

#### Scenario: Ring popover shows the numbers
- **GIVEN** the mobile header for a session at 13% context usage that cost $0.99
- **WHEN** the user taps the ring
- **THEN** a popover reads `13% · 127.0k of 1.0M tokens · $0.99`

#### Scenario: Zero cost is omitted
- **GIVEN** a session at 13% context usage with no cost yet
- **WHEN** the user taps the ring
- **THEN** the popover reads `13% · 127.0k of 1.0M tokens`

#### Scenario: Escape closes the popover
- **GIVEN** the ring popover is open
- **WHEN** the user presses Escape
- **THEN** the popover closes and focus returns to the ring button

#### Scenario: Details opens a full-screen sheet
- **GIVEN** the mobile ring popover shows a breakdown
- **WHEN** the user taps `Details`
- **THEN** the breakdown tables render in a full-screen sheet with a `Back` button
