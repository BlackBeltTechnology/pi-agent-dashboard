# Spec Delta

## MODIFIED Requirements

### Requirement: One status capsule is the folder's only liveness surface

The folder header SHALL render exactly one status capsule per folder, replacing the raw session count, the needs-you pill and the collapsed-only status rollup. No other element in the folder header SHALL report session liveness.

The capsule SHALL render in **both** collapse states — expanded and collapsed — so folder liveness does not disappear when the user expands the folder to inspect it. The idle count SHALL render only while the folder is collapsed: expanded, every idle session is a visible row. When a collapsed folder also shows a notice label (`folder-action-banner`), the idle count SHALL give way to it. Counts SHALL render as a shape and a number without a box of their own.

#### Scenario: Capsule replaces the three counters

- **GIVEN** a folder with 723 sessions, 4 of which need the user
- **WHEN** the folder header renders
- **THEN** a single element with test id `folder-status-capsule-<cwd>` SHALL render
- **AND** no raw `(723)` session count, needs-you pill or separate status rollup SHALL render

#### Scenario: Capsule survives expansion

- **GIVEN** a collapsed folder rendering the capsule
- **WHEN** the user expands the folder
- **THEN** the capsule SHALL remain rendered with the same needs-you, error and working segments

### Requirement: Empty segments do not render

A segment whose count is zero SHALL be absent. A collapsed folder with only idle sessions SHALL render a capsule consisting of the single inert idle count. A folder with no countable sessions after the exclusions above SHALL render no capsule — including a folder whose sessions have all ended, whose size remains reported by the folder's existing `N ended` disclosure row.

#### Scenario: Only-idle folder

- **GIVEN** a collapsed folder with 12 idle sessions and nothing else
- **WHEN** the capsule renders
- **THEN** only the inert idle segment SHALL render

#### Scenario: Empty folder renders no capsule

- **GIVEN** a folder with zero sessions
- **WHEN** the folder header renders
- **THEN** no `folder-status-capsule-<cwd>` element SHALL render

#### Scenario: All-ended folder renders no capsule

- **GIVEN** a folder whose sessions have all ended
- **WHEN** the folder header renders
- **THEN** no capsule SHALL render
- **AND** the folder's `N ended` disclosure row SHALL continue to report them

### Requirement: A noticed session counts as idle

A session carrying a non-error notice SHALL be counted in the idle segment. Supplying the status flags makes the shared derivation reach its `notice` shape, which has no segment of its own; the capsule SHALL map that shape to `idle` rather than dropping it, preserving the count the flagless derivation produces today.

#### Scenario: Notice does not vanish from the count

- **GIVEN** a collapsed folder with one idle session carrying a notice and no other sessions
- **WHEN** the capsule renders
- **THEN** an idle segment counting 1 SHALL render

### Requirement: Capsule uses the session-status token family, not the message-severity family

Segment colours SHALL be drawn from the existing semantic session-status tokens `--status-{needs-you,working,error}`, which are the same tokens the SessionCard dot and the outgoing pill/rollup consume, keeping the capsule in lockstep with the per-card dot for the same session.

The capsule SHALL NOT use the `--severity-*` triples: those are the message/toast-and-banner colour source of truth, they carry no needs-you (purple) member, and their warning tier is orange where session `working` is yellow — following them would make the capsule disagree with the card dot for the same session.

The idle count SHALL use the secondary text colour, like the idle shape of a row. No new CSS custom property SHALL be added for the capsule.

#### Scenario: Colours come from the status family

- **WHEN** the capsule renders its working segment
- **THEN** its colour SHALL resolve from the `--status-working` custom property
- **AND** SHALL reference the same custom property the working session-card dot references (token identity, not rendered-pixel equality — the segment may tint it as the outgoing pill does)

#### Scenario: No new token is introduced

- **WHEN** the capsule renders any segment
- **THEN** no CSS custom property added by this change SHALL be required
