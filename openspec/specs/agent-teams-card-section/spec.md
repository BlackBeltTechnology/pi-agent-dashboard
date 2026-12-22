# agent-teams-card-section Specification

## Purpose
Show a team as one collapsible TEAM section inside the lead's session card, so the lead and its team read as a single unit in the sidebar and members can be selected from it.

## Requirements

### Requirement: Team is a collapsible TEAM section of the lead card

The plugin SHALL declare a `cardSections` entry `{ id: "team", label: "TEAM", slot: "session-card-team" }` and claim `session-card-team`, gated by `isTeamSession`, so the host's `SessionCard` renders a titled TEAM subcard inside the lead session's card. Collapsed, the section SHALL show the member count, working count, an attention badge and member chips. Expanded, it SHALL list one row per member with glyph, name, role and status text. The section SHALL expose `aria-expanded` on its toggle and SHALL NOT convey status by colour alone.

#### Scenario: Collapsed section
- **WHEN** the lead card renders with the section collapsed
- **THEN** it shows `n members · k working`, a warning badge when any member is disconnected, failed or degraded, and chips for the first four members with `+N` for the rest

#### Scenario: Expanded section
- **WHEN** the user expands the section
- **THEN** each member row shows its status glyph and status text and the toggle reports `aria-expanded="true"`

#### Scenario: Plain session
- **WHEN** a session has no team ref
- **THEN** no TEAM subcard renders

### Requirement: Members are selected from the TEAM section

Activating a member chip or row SHALL open that member's session in the chat view and mark the member `aria-current`. A member without a session (in-process) SHALL open its read-only drill-down instead. Chips and rows SHALL be keyboard operable with a visible focus ring.

#### Scenario: Select a session-backed member
- **WHEN** the user activates the chip for alice
- **THEN** alice's session opens and alice's chip is `aria-current="true"`

#### Scenario: Select an in-process member
- **WHEN** the user activates an in-process member
- **THEN** its read-only history opens and no session navigation occurs

### Requirement: Teammate sessions are folded into the lead card

The sidebar SHALL NOT list teammate sessions of a team as separate cards while their lead card is present and renders the TEAM section; they SHALL be reachable through the TEAM section. When the lead card does not render the section (phone layout, section switched off, plugin disabled, team closed), when a live teammate's lead has ended, or while a search, tag or folder filter is active, teammate cards SHALL be listed as usual. A teammate whose lead session is absent from the list SHALL still appear as its own card with a one-line `member of <team>` section. Hiding SHALL never remove a session from the session store or from search.

#### Scenario: Lead present
- **WHEN** the lead and two teammates are listed
- **THEN** one card renders for the team and the teammates are selectable from its TEAM section

#### Scenario: Lead absent
- **WHEN** a teammate's lead session is not in the list
- **THEN** the teammate card renders with `member of <team>` and is not hidden

#### Scenario: Attention while folded
- **WHEN** a hidden teammate disconnects or fails
- **THEN** the lead card's attention badge counts it

#### Scenario: TEAM section not shown
- **WHEN** the user switches the TEAM card section off
- **THEN** the teammates are listed as their own cards again

#### Scenario: Search
- **WHEN** a session search matches a folded teammate
- **THEN** that teammate's own card is listed
