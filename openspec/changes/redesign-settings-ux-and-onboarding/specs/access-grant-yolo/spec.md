## ADDED Requirements

### Requirement: Stop asking from a prompt is a fresh, bounded activation

Choosing "Stop asking for a while" in a filesystem prompt SHALL show a "Stop asking for" select with exactly 15 minutes, 30 minutes and 1 hour, and the warning note "Ends at <time>. A countdown shows at the top of the session; Stop now ends it early." Its help SHALL say it applies to the chosen folder only and that sudo and other folders still ask. Allow SHALL count as a fresh, explicit activation with that scope and length; no longer option SHALL be offered.

#### Scenario: Timer shown before Allow

- **WHEN** the operator selects "Stop asking for a while" with "1 hour" at 3:12 PM
- **THEN** the note SHALL read "Ends at 4:12 PM. A countdown shows at the top of the session; Stop now ends it early."

#### Scenario: No window beyond one hour

- **WHEN** the "Stop asking for" select is opened
- **THEN** it SHALL offer only 15 minutes, 30 minutes and 1 hour

#### Scenario: Scope is the project root

- **GIVEN** the denial's ladder holds the project root `~/Projects/Pi-Packages/pi-agent-dashboard`
- **WHEN** the operator allows with "Stop asking for a while"
- **THEN** the session's root SHALL be that project root, and a later denial in `~/dotfiles` SHALL still prompt

#### Scenario: Don't allow starts nothing

- **WHEN** the operator selects "Stop asking for a while" and chooses Don't allow
- **THEN** the request SHALL be denied and no YOLO session SHALL start

### Requirement: A running Stop asking shows a countdown in the session

While a YOLO session covers a session's folder, that session's header SHALL show a warning pill "Not asking · <mm:ss>" with the screen-reader text "left, files in this project", and a "Stop now" button that ends YOLO at once. No surface SHALL offer to add time to a running session ("Add 15 minutes" or similar). The only way to change the end time SHALL be a new, explicit Stop asking activation, whose end time is now + its chosen length (at most 1 hour).

#### Scenario: Countdown pill in the session

- **GIVEN** Stop asking is running with 59:48 left
- **WHEN** the session is shown
- **THEN** its header SHALL show "Not asking · 59:48" and "Stop now", and screen readers SHALL hear "left, files in this project"

#### Scenario: Stop now

- **WHEN** the operator chooses "Stop now"
- **THEN** Stop asking SHALL end and the next access outside the session folder SHALL prompt again

#### Scenario: No extend action

- **WHEN** a YOLO session is running
- **THEN** no add-time control SHALL exist on any surface, and only a new Stop asking activation SHALL set a new end time (now + its length)

## MODIFIED Requirements

### Requirement: YOLO is activatable from each surface where it is wanted

YOLO SHALL be activatable from three surfaces, each pre-supplying what it already
knows, so that reaching for it never requires navigating away from the situation
that prompted it:

1. **Security & access ▸ Folder access ▸ Stop asking** — the full control: a
   "For how long" select (15 min, 30 min, 1 hour), a "Where" select of the
   offered roots, and the explicit unscoped choice labelled "Global", which SHALL
   NOT be pre-selected and SHALL show a warning when chosen.
2. **The grant dialog itself** — the "Stop asking for a while" card. Its scope
   SHALL come from the ladder that denial already carries: the project root when
   it is a rung, else the narrowest rung. Choosing the card SHALL NOT answer the
   denial in hand: Allow answers it allow-once and starts YOLO; Don't allow
   denies it and starts nothing.
3. **Folder settings ▸ Folder access** — an action scoped to that folder, with
   the folder pre-selected as the root.

Every surface SHALL write to the same single YOLO session state. Activating from
one surface SHALL be visible from the others. There SHALL NOT be per-directory
YOLO state stored separately from the global session.

Where a surface offers activation while a session is already active, it SHALL
offer adding its root to that session rather than starting a second one. That
new Stop asking SHALL count as a fresh activation: the session's end time SHALL
become now + the newly chosen length, and the surface SHALL show that end time
before the operator confirms.

#### Scenario: Activating from a prompt uses that denial's ladder

- **GIVEN** a grant dialog for a filesystem denial
- **WHEN** the operator activates YOLO from it
- **THEN** the root SHALL be drawn from that denial's ancestor ladder (the project root when it is a rung, else the narrowest rung)
- **AND** the denial in hand SHALL still require an explicit verdict

#### Scenario: Activating from a directory page pre-selects that directory

- **WHEN** the operator activates YOLO from Folder settings ▸ Folder access
- **THEN** that folder SHALL be the pre-selected root

#### Scenario: All surfaces share one session

- **GIVEN** YOLO was activated from Folder settings ▸ Folder access
- **WHEN** Security & access ▸ Folder access is opened
- **THEN** it SHALL show that same active session, not a separate one

#### Scenario: A second surface adds rather than restarts

- **GIVEN** an active YOLO session
- **WHEN** the operator activates YOLO from another folder or from a prompt
- **THEN** that root SHALL be added to the existing session
- **AND** the end time SHALL become now + the newly chosen length (for example 10:00 left, a prompt picks 1 hour at 3:12 PM → ends at 4:12 PM)

#### Scenario: Global is never pre-selected

- **WHEN** Security & access ▸ Folder access ▸ Stop asking is shown
- **THEN** "Where" SHALL NOT start on "Global", and choosing it SHALL show "Every folder pi can reach stops asking until the time ends."
