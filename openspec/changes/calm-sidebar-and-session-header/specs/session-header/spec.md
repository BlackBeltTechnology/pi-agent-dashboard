# Spec Delta

## MODIFIED Requirements

### Requirement: Desktop session header SHALL be one row of three zones

The desktop `SessionHeader` SHALL render one row at least 48 px tall in three zones. Leading: back, title menu button (16 px semibold), meta line. Middle: footer segments, vault chip. Trailing: Modules, Changed files, Resume, Fork, layout switch, View. Header-owned controls SHALL use labels of at least 12 px and be at least 32 px tall; shared tag chips and plugin segments keep their own sizes. The header SHALL name the attached OpenSpec change. It SHALL NOT render Attach, a Reveal button, a refresh button or a rename pencil.

#### Scenario: Live session header order

- **GIVEN** a live session with changed files and no modules
- **WHEN** the desktop header renders
- **THEN** the controls appear in order: back, title menu button, meta line, Changed Files, layout switch, View
- **AND** no element with `data-testid="refresh-chat"` is visible until the title menu is open

#### Scenario: Ended session keeps Resume and Fork

- **GIVEN** an ended session with a session file and an `onResume` callback
- **WHEN** the desktop header renders
- **THEN** Resume and Fork render in the trailing zone before the layout switch

#### Scenario: No attach surface in the header

- **GIVEN** a session with an attached OpenSpec change
- **WHEN** the desktop header renders
- **THEN** the header shows the change name, with phase and task progress in its tooltip, and activating it opens the proposal
- **AND** for an archived change it opens the archived proposal and the tooltip says when it was archived; for a change that is not found the name is plain text and the tooltip says so
- **AND** the header shows no Attach button and no artifact letters

### Requirement: Header meta line SHALL label the session clock

The meta line SHALL show, in order: the context ring, the session clock with its icon, the attached change name, or without one the change the session works on, or without one the bare phase, and a tags control with the number of tags that opens the tag editor. The pi version SHALL be in the tooltip and accessible name of the clock (`session-clock`), at every width; the pi-below-floor warning SHALL render in the meta line when it applies. The clock SHALL read `<duration>` for a live session, with "Running for <duration>" in its tooltip and accessible name, and `ended · ran <duration>` for an ended one, where the duration is `lastActivityAt − startedAt`, or `ended` when `lastActivityAt` is absent. The clock SHALL tick once per second inside its own component so the rest of the header does not re-render.

#### Scenario: Live clock is labelled

- **GIVEN** a live session started 5 minutes 32 seconds ago
- **WHEN** the header renders
- **THEN** the meta line reads `5m 32s` and its tooltip says "Running for 5m 32s"

#### Scenario: Ended clock is labelled

- **GIVEN** an ended session that ran for 42 minutes
- **WHEN** the header renders
- **THEN** the meta line reads `ended · ran 42m`

#### Scenario: Ended clock never shows a negative duration

- **GIVEN** an ended session whose `lastActivityAt` is earlier than its `startedAt`
- **WHEN** the header renders
- **THEN** the meta line reads `ended · ran 0s`

#### Scenario: Clock never shows a negative duration

- **GIVEN** a live session whose `startedAt` is ahead of the browser clock
- **WHEN** the header renders
- **THEN** the meta line reads `0s`

#### Scenario: Clock tick does not re-render the header

- **GIVEN** an idle live session with the header mounted
- **WHEN** three seconds pass
- **THEN** only the clock component re-renders; the `SessionHeader` component does not commit

#### Scenario: Below-floor warning replaces the version text

- **GIVEN** a session whose `piBelowFloor` is set
- **WHEN** the header renders
- **THEN** the pi-below-floor warning pill renders in the meta line

### Requirement: Header SHALL collapse by priority in narrow containers

Below a 760 px header container width, the header SHALL shorten the change name first, then the footer segments, then move the meta line under the title, render the layout switch and the View menu icon-only with accessible names and tooltips, and hide the Changed Files word while keeping its counts and its accessible name. The title SHALL stay on one line and truncate with an ellipsis, with the full name in its tooltip; it SHALL NOT wrap.

#### Scenario: Long title truncates instead of wrapping

- **GIVEN** a 560 px wide header and a 66-character session name
- **WHEN** the header renders
- **THEN** the title occupies one line ending in an ellipsis
- **AND** the layout switch keeps three visible segments of at least 32 px

#### Scenario: Low-priority meta hides first

- **GIVEN** a 560 px wide header
- **WHEN** the header renders
- **THEN** the change name truncates with its full value in the tooltip while the tags control, the clock and the context ring stay whole
