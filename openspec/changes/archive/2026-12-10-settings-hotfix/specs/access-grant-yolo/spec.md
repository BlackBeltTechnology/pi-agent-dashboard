## ADDED Requirements

### Requirement: Stop asking Where is a folder picker button
On Folder access › Stop asking, "Where" SHALL be a button (`yolo-where`) showing the chosen folder, only the visual form of today's choices. Its menu SHALL list today's offered roots (rows `yolo-where-option`, path in `data-path`, check on the chosen), then "Every folder" (today's "Global", unscoped; `yolo-where-every`) last, never preselected. It SHALL offer no other folder and no directory picker. As today it SHALL start on the first root, or read "Choose where" with none.

#### Scenario: Rows and check
- **GIVEN** the selected session's working directory is `~/Projects/pi-agent-dashboard/packages/client`, the roots request offers `~/Projects/pi-agent-dashboard/packages/client` and `~/Projects/pi-agent-dashboard`, and `pi-agent-dashboard` is chosen
- **WHEN** the Where menu opens
- **THEN** it SHALL list `client` and `pi-agent-dashboard` in the order the request answers them, then "Every folder" last
- **AND** only `pi-agent-dashboard` SHALL carry a check

#### Scenario: No session selected
- **GIVEN** no session is selected, so no root is offered
- **WHEN** Stop asking renders
- **THEN** "Where" SHALL read "Choose where", its menu SHALL offer only "Every folder", and Start SHALL stay disabled until a choice is made

### Requirement: Where choices are today's roots ladder
The offered roots SHALL come from today's single unchanged `GET /api/access/yolo/roots?base=<folder>` request for the selected session's working directory (or the fixed folder). Start SHALL send today's activation: `base` = that folder and `root` = the chosen root, or `unscoped: true` for "Every folder". The server's existing check decides; a refusal SHALL show as the Stop asking error. No endpoint, mode or request is added.

#### Scenario: Starting on a rung
- **GIVEN** the selected session's working directory is `~/Projects/pi-agent-dashboard/packages/client`
- **WHEN** the operator chooses `pi-agent-dashboard` and activates Start
- **THEN** the activation SHALL send `base` `~/Projects/pi-agent-dashboard/packages/client` and `root` `~/Projects/pi-agent-dashboard`

#### Scenario: Starting on Every folder
- **WHEN** the operator chooses "Every folder" and activates Start
- **THEN** the activation SHALL send `unscoped: true`, as today's "Global" does

## MODIFIED Requirements

### Requirement: YOLO is activatable from each surface where it is wanted

YOLO SHALL be activatable from three surfaces, each pre-supplying what it already
knows, so that reaching for it never requires navigating away from the situation
that prompted it:

1. **Security & access › Folder access › Stop asking** — the full control: a
   "For how long" select (15 min, 30 min, 1 hour), a "Where" folder picker
   button of the offered roots, and the explicit unscoped choice labelled
   "Every folder", which SHALL NOT be pre-selected and SHALL show a warning when
   chosen.
2. **The grant dialog itself** — the "Stop asking for a while" card. Its scope
   SHALL come from the ladder that denial already carries: the project root when
   it is a rung, else the narrowest rung. Choosing the card SHALL NOT answer the
   denial in hand: Allow answers it allow-once and starts YOLO; Don't allow
   denies it and starts nothing.
3. **Folder settings › Folder access** — an action scoped to that folder, with
   the folder pre-selected as the root.

Every surface SHALL write to the same single YOLO session state. Activating from
one surface SHALL be visible from the others. There SHALL NOT be per-directory
YOLO state stored separately from the global session.

Where a surface offers activation while a session is already active, it SHALL
offer adding its root to that session rather than starting a second one, and
SHALL state that doing so does not extend the timer.

#### Scenario: Activating from a prompt uses that denial's ladder

- **GIVEN** a grant dialog for a filesystem denial
- **WHEN** the operator activates YOLO from it
- **THEN** the root SHALL be drawn from that denial's ancestor ladder (the project root when it is a rung, else the narrowest rung)
- **AND** the denial in hand SHALL still require an explicit verdict

#### Scenario: Activating from a directory page pre-selects that directory

- **WHEN** the operator activates YOLO from Folder settings › Folder access
- **THEN** that folder SHALL be the pre-selected root

#### Scenario: All surfaces share one session

- **GIVEN** YOLO was activated from Folder settings › Folder access
- **WHEN** Security & access › Folder access is opened
- **THEN** it SHALL show that same active session, not a separate one

#### Scenario: A second surface adds rather than restarts

- **GIVEN** an active YOLO session
- **WHEN** the operator activates YOLO from another folder or from a prompt
- **THEN** that root SHALL be added to the existing session
- **AND** the end time SHALL stay unchanged

#### Scenario: Global is never pre-selected

- **WHEN** Security & access › Folder access › Stop asking is shown
- **THEN** "Where" SHALL NOT start on "Every folder", and choosing "Every folder" SHALL show "Every folder pi can reach stops asking until the time ends."
