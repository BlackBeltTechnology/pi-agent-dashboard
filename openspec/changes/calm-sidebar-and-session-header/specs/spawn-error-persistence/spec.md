# Spec Delta

## MODIFIED Requirements

### Requirement: Persistent resume error display
When a session resume fails, the error SHALL be shown as a persistent dismissible warning line on the session row, not only logged to console.

#### Scenario: Resume fails with error message

- **WHEN** a `resume_result` message arrives with `success: false`
- **THEN** a dismissible warning line with the reason SHALL be shown on the session row
- **AND** the `resuming` flag SHALL be cleared

#### Scenario: User dismisses resume error

- **WHEN** user clicks the dismiss button of the warning line
- **THEN** the line SHALL disappear
