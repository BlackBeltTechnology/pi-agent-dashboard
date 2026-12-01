## MODIFIED Requirements

### Requirement: ToolCallStep auto-expands for image results
The `ToolCallStep` component SHALL default to expanded when the tool result contains image attachments. For tool results without images, the default SHALL remain collapsed, except where a `tool-renderer` claim opts in (`expandWhileRunning` while running, `expandWhenComplete` when complete) and for the built-in `ask_user` and `canvas` rows.

#### Scenario: Image tool result is expanded by default
- **WHEN** a tool call step renders with image attachments
- **THEN** the step SHALL be expanded (content visible) without user interaction

#### Scenario: Non-image tool result is collapsed by default
- **WHEN** a tool call step renders without image attachments, and no claim opt-in or built-in exception applies
- **THEN** the step SHALL be collapsed by default

#### Scenario: Claim opts a completed row in
- **WHEN** a completed non-image row's claim returns true from `expandWhenComplete`
- **THEN** the step SHALL be expanded by default
