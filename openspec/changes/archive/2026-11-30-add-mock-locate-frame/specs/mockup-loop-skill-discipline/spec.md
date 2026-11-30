## ADDED Requirements

### Requirement: Every mock starts with a Locate frame
The `frontend-mockup-loop` skill SHALL require every live-component mock the agent
creates or edits to declare a Locate frame before it is shown, plus a phone Locate
frame when it has a phone frame.
The Locate page SHALL use the real app shell, start at the landing view, take only steps
a user can take, and end with `spot` on the reviewed part (for a new part: at its
proposed entry point). Static boards under the static exception and the package's
example mocks are exempt.

#### Scenario: New mock
- **WHEN** an agent following the skill writes a mock of a panel reached through the sidebar and a tab
- **THEN** the mock declares a Locate frame whose steps click the sidebar entry and the tab and end with `spot` on the panel

#### Scenario: Part that does not exist yet
- **WHEN** the mock proposes a new button that opens a new dialog
- **THEN** the Locate path clicks the proposed button and ends with `spot` on the dialog

#### Scenario: Old mock only shown
- **WHEN** the agent shows an existing mock without a Locate frame that it did not edit
- **THEN** the skill does not require a Locate frame, and the first link is `#<id>/1`

#### Scenario: Static board exempt
- **WHEN** the agent builds a static board under the geometry-repro exception
- **THEN** the skill does not require a Locate frame for it

### Requirement: Locate is checked and linked first
Before showing a mock it created or edited, the skill's checklist SHALL have the agent
run the check command on the mock id with a zero exit, and the first reference it gives
the user SHALL be `#<id>/locate`. For an untouched mock without a Locate frame, the
first reference is its first frame.

#### Scenario: Showing the mock
- **WHEN** the agent shows a mock to the user
- **THEN** it has run the check command on the mock id with a zero exit, and the first reference link it gives is `#<id>/locate`
