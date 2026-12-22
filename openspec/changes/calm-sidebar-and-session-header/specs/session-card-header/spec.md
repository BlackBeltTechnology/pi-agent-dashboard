# Spec Delta

## MODIFIED Requirements

### Requirement: Meta row shows the model id with context and cost
The facts line of a session row (`sidebar-session-row`) SHALL render the model label and the start word. A flexible gap follows, then the context reading (when the `contextUsageBar` display preference is on) and the cost (when `cost > 0`).

The model label SHALL show the model id part of `session.model`: the text after the first `/`, per `parseModelId`. When that part is empty, the full value is shown. The thinking level, when present, is appended in parentheses as today. The element's `title` SHALL carry the full `session.model` value. A model value without `/` SHALL be shown unchanged.

The model label SHALL be the element that shrinks first (ellipsis, keeping at least 6 characters' width). The start word, context reading and cost SHALL NOT shrink. The facts line SHALL NOT overflow the row.

When `session.model` is absent, no model label SHALL render. The facts line SHALL NOT render when it has no model label, no start word, no context reading and no cost.

#### Scenario: Provider prefix is hidden on the card

- **WHEN** a session has `model: "anthropic/claude-opus-4-1"` and `thinkingLevel: "high"`
- **THEN** the meta row SHALL show `claude-opus-4-1 (high)`
- **AND** the model element's `title` SHALL contain `anthropic/claude-opus-4-1`

#### Scenario: Bare model id unchanged

- **WHEN** a session has `model: "gpt-5"`
- **THEN** the meta row SHALL show `gpt-5`

#### Scenario: Narrow card with all session chips does not overflow

- **GIVEN** a headless session with a long model id, a context reading and a cost
- **WHEN** its row renders in a 280 px sidebar
- **THEN** the model label SHALL truncate and the start word, the context reading and the cost SHALL be whole

#### Scenario: Absent model omits the label

- **WHEN** a session has no `model` and `cost: 0.12`
- **THEN** the meta row SHALL render the cost and no model label

#### Scenario: Zero cost hides the cost

- **WHEN** a session has `cost: 0`
- **THEN** the meta row SHALL NOT render a cost element

## REMOVED Requirements

### Requirement: Desktop session card header zone renders four rows in a fixed order
**Reason**: The row order changes for every session row.
**Migration**: See `sidebar-session-row`, "Row reads title, sentence, facts in a fixed order".

### Requirement: Status row carries the activity indicator and host pressure
**Reason**: The status row becomes one sentence; host pressure becomes a warning line.
**Migration**: See `sidebar-session-row`, "One sentence says what is happening" and "Warnings are one line each".

### Requirement: Git row orders worktree first and truncates only the branch
**Reason**: Git facts move to the detail lines of the selected row.
**Migration**: See `sidebar-session-row`, "Branch line keeps every git fact".

### Requirement: Missing-folder pill sits in the title row and is independent of git
**Reason**: A missing folder is a warning line like every other warning.
**Migration**: See `sidebar-session-row`, "Warnings are one line each".
