# Spec Delta

## MODIFIED Requirements

### Requirement: Recommended Extensions exposes Install-all-missing action
The Recommended section SHALL offer one "Install" menu button in its header whenever any entry is missing. The menu SHALL hold two items, each showing its count: "Install suggested" queues every required or strongly-suggested entry that is not active in pi; "Install all missing" queues every entry that is not active in pi. Both SHALL queue in manifest order, using each entry's installed scope if present, else the section's scope. Both items SHALL be reachable without expanding "Show all". The header SHALL NOT show a separate "N suggested missing" text. An item SHALL be disabled when nothing it covers is missing or every entry it covers is already queued or running; a disabled item SHALL be `aria-disabled` and show its reason on its own line, referenced by `aria-describedby` (never tooltip-only). The menu button SHALL be hidden when nothing is missing.

#### Scenario: Button enqueues all missing entries
- **GIVEN** 5 strongly-suggested entries, 3 of them inactive, and 10 inactive optional entries
- **WHEN** the user opens the Install menu and picks "Install suggested"
- **THEN** 3 installs are queued in manifest order
- **AND** picking "Install all missing" queues all 13 in manifest order

#### Scenario: Install all missing reachable without Show all
- **GIVEN** more recommended entries than the compact list shows
- **WHEN** the list is collapsed
- **THEN** the Install menu still offers "Install all missing" with its count

#### Scenario: Button respects per-entry installed scope
- **WHEN** an entry with `installed.scope === "global"` is queued from a folder-scoped section
- **THEN** its install uses scope `global`

#### Scenario: Button disabled when nothing to do
- **WHEN** every recommended entry is active
- **THEN** the Install menu button is not shown

#### Scenario: Button disabled while batch in flight
- **WHEN** "Install suggested" was picked and every entry it covers is queued or running
- **THEN** the "Install suggested" item is disabled, with a reason line saying its installs are already queued, until a covered entry becomes missing again

#### Scenario: No separate missing-count text
- **WHEN** suggested entries are missing
- **THEN** the section header shows the Install menu button and no "N suggested missing" text

### Requirement: Duplicate enqueue is a no-op
Enqueueing a package operation identical to one already queued or running (same action, source, scope, folder and, for a move, destination) SHALL NOT create a second job, from any component or browser tab. A different action, scope or folder for the same source SHALL be accepted.

#### Scenario: Double-click on Install button
- **WHEN** the user clicks Install twice in rapid succession
- **THEN** the package is installed exactly once

#### Scenario: Install all overlapping with manual click
- **WHEN** the user clicked Install on A, then picks "Install suggested" or "Install all missing" from the Install menu, which also includes A
- **THEN** A runs exactly once

#### Scenario: Same source, different action is accepted
- **GIVEN** an update of `npm:foo` is queued
- **WHEN** a remove of `npm:foo` is enqueued
- **THEN** both jobs are queued
