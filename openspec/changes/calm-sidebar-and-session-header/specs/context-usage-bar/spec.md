# Spec Delta

## MODIFIED Requirements

### Requirement: Context usage bar shows a compaction badge with reason and token reduction

When session state carries compaction metadata (`reason`, estimated post-compaction tokens — pi 0.79.8/0.79.10+), a small visible badge/pill SHALL render next to the context usage reading showing a reason label and the approximate token reduction, e.g. `auto-threshold −12.4k`. The reason label mapping SHALL be: `manual` → "manual", `threshold` → "auto-threshold", `overflow` → "overflow-retry". The reduction SHALL be shown as abbreviated tokens (pre-compaction − estimated post-compaction). When the metadata is absent NO badge SHALL render and the reading SHALL be unchanged. The label/abbreviation derivation SHALL be a pure function (unit-testable independently of the DOM).

#### Scenario: Auto-threshold compaction renders a visible badge
- **WHEN** session state has `reason:"threshold"` and an estimated post-compaction token count yielding a 12,400-token reduction
- **THEN** a visible badge SHALL render next to the reading with text `auto-threshold −12.4k`

#### Scenario: Reason label mapping (pure function)
- **WHEN** the label deriver is called with `reason` ∈ {`manual`,`threshold`,`overflow`}
- **THEN** it SHALL return {`"manual"`,`"auto-threshold"`,`"overflow-retry"`} respectively

#### Scenario: No metadata renders no badge
- **WHEN** session state has no compaction metadata
- **THEN** no badge SHALL render and the reading SHALL be unchanged

## ADDED Requirements

### Requirement: Context use shows as a ring and a percentage on session rows

Session rows SHALL show context window use as a small ring and a percentage on the facts line, before the cost. The ring and the number SHALL use the same colour steps as the context ring in the chat header. The cost SHALL remain. The `contextUsageBar` display preference SHALL keep switching the reading on and off.

#### Scenario: Reading sits before the cost

- **WHEN** a session row renders with context data and a cost
- **THEN** the facts line SHALL show the ring, the percentage and then the cost

#### Scenario: Same steps as the chat header

- **WHEN** a session uses 86% of its context window
- **THEN** the row and the chat header SHALL show the same colour for it

#### Scenario: High use is not colour alone

- **WHEN** context use is above 70%
- **THEN** the percentage SHALL also be bold

#### Scenario: No context data available

- **WHEN** a session has no context usage data yet
- **THEN** no reading SHALL render and the cost SHALL keep its position

#### Scenario: Token counts on hover

- **WHEN** the user hovers over the reading
- **THEN** a tooltip SHALL show the percentage and the token counts (for example "42% context used (50,000 / 120,000)")

## REMOVED Requirements

### Requirement: Context usage gradient bar on session cards
**Reason**: A bar without a number says less than a ring with one, and used other colour steps than the chat header.
**Migration**: See "Context use shows as a ring and a percentage on session rows".
