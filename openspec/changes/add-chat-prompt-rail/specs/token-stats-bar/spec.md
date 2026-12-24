# Spec Delta

## MODIFIED Requirements

### Requirement: Click-to-scroll
Clicking a bar with `turnIndex >= 0` SHALL scroll the ChatView to the corresponding turn's user message.

#### Scenario: Bar click triggers scroll
- **WHEN** user clicks on a bar with `turn.turnIndex >= 0`
- **THEN** the `onTurnClick` callback is called with `turn.turnIndex`

#### Scenario: Tool-only bars not clickable
- **WHEN** a bar has `turn.turnIndex === -1` (tool-only turn)
- **THEN** no click handler is attached and no cursor-pointer is shown

#### Scenario: ChatView scrolls to turn
- **WHEN** `scrollToTurn(turnIndex)` is called on ChatView
- **THEN** the scroll container scrolls instantly to the element with `data-turn="${turnIndex}"`
- **AND** content rendered above that element in the same row, such as the previous turn's change summary, does not take its place at the top

#### Scenario: Scroll does not fight auto-scroll
- **WHEN** `scrollToTurn` is called during streaming for a turn that does not land at the end of the chat
- **THEN** the view stays on that turn while the reply grows
