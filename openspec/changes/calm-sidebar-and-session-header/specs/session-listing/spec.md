# Spec Delta

## MODIFIED Requirements

### Requirement: Session card badge tooltip shows original spawn time

The session name and the age SHALL expose the session's original `startedAt` in a tooltip, formatted as a localized human-readable absolute timestamp prefixed with `"Started "`.

#### Scenario: Hover reveals spawn time

- **WHEN** the user hovers the name of a session that started yesterday at 12:13
- **THEN** the browser SHALL display a tooltip containing `"Started "` followed by a localized representation of that timestamp
