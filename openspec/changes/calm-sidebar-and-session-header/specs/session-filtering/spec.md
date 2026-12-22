# Spec Delta

## MODIFIED Requirements

### Requirement: Show hidden toggle

The sidebar SHALL include a `Show hidden` toggle inside the sidebar header's filter-funnel popover, next to the Include archive toggle. The toggle SHALL show an eye-off icon and the label `Hidden`. It SHALL render in the same style as the `Archived` toggle beside it. The toggle SHALL expose its pressed state, and the funnel trigger SHALL show how many filters of the panel are on (Include archive, Show hidden, and each selected tag and phase). Hidden sessions are auto-hidden headless workers only; there is no manual hide. When enabled, hidden sessions SHALL reappear in the list with a muted visual style (reduced opacity). Hidden sessions SHALL also show resume/fork buttons. No unhide button SHALL be rendered.

The previous companion `Active only` toggle SHALL be removed; ended sessions are now visible by default inside their folder's collapsible ended-sessions group rather than hidden behind a toggle.

#### Scenario: Show hidden is the only filter chip in the header

- **WHEN** the user opens the sidebar header's filter funnel
- **THEN** the popover SHALL contain a `Show hidden` toggle and an `Include archive` toggle and SHALL NOT contain an `Active only` toggle
- **AND** the filter row itself SHALL show no `Show hidden` chip

#### Scenario: Funnel toggles share one style

- **WHEN** the user opens the sidebar header's filter funnel
- **THEN** the `Hidden` toggle SHALL show an icon and a Title-Case label, as the `Archived` toggle does
- **AND** turning `Hidden` on SHALL set `aria-pressed="true"` and show the selected-chip look, and turning it off SHALL undo both
- **AND** the `Archived` toggle SHALL follow the same rules

#### Scenario: Funnel counts its own filters

- **GIVEN** `Show hidden` and `Include archive` are both off
- **WHEN** the user turns `Show hidden` on
- **THEN** the funnel trigger SHALL show a badge of 1 and its accessible name SHALL state that one funnel filter is on
- **AND** selecting one tag SHALL raise the badge to 2
- **AND** with every filter off the trigger SHALL show no badge

#### Scenario: Reveal hidden sessions

- **WHEN** the user enables `Show hidden`
- **THEN** all hidden sessions SHALL appear in the list with reduced opacity and resume/fork action buttons
- **AND** no unhide button SHALL be present

#### Scenario: Unhide a session

- **WHEN** a hidden session is revealed via `Show hidden`
- **THEN** no unhide `[↩]` button SHALL be rendered and no browser message SHALL be able to clear `hidden`; the only way out of the hidden set is the session ending and being archived
