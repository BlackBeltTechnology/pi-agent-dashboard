# Spec Delta

## MODIFIED Requirements

### Requirement: Session card archive affordance

On desktop a session row SHALL offer an archive button among its row controls (`sidebar-session-row`) when the session is `ended` or alive-but-idle, and SHALL NOT offer it while the session is running a turn. For an ended session, clicking it SHALL send `archive_session` immediately. For an alive idle session, clicking it SHALL open a confirmation dialog stating the session will be ended, and SHALL send `archive_session` only on confirm. The per-card hide/unhide buttons SHALL NOT be rendered.

#### Scenario: Ended card shows archive

- **WHEN** a card renders for an ended session
- **THEN** its row controls SHALL include the archive button and no hide button

#### Scenario: Running card hides archive

- **WHEN** a card renders for a session currently running a turn
- **THEN** its row controls SHALL NOT include the archive button

#### Scenario: Idle card shows archive

- **WHEN** a card renders for an alive session that is idle
- **THEN** its row controls SHALL include the archive button

#### Scenario: Idle archive asks for confirmation

- **WHEN** the user clicks archive on an alive idle session
- **THEN** a confirmation dialog SHALL appear and `archive_session` SHALL be sent only after confirm

#### Scenario: Ended archive needs no confirmation

- **WHEN** the user clicks archive on an ended session
- **THEN** `archive_session` SHALL be sent without a dialog
