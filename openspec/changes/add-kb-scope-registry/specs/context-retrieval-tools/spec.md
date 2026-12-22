# Spec Delta

## MODIFIED Requirements

### Requirement: The kb tools stay unchanged in this phase
kb-extension SHALL keep `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` registered, active, declared to the model, and unchanged in description, parameters and behaviour, whatever the context manager's state. The scope names and descriptions that `kb-scope-registry` adds for contributed scopes are not a change in this sense; they SHALL NOT depend on the context manager's state either. The context manager SHALL NOT hide them in this phase.

#### Scenario: Old call in an active session
- **WHEN** the context manager is active and the model calls `kb_search`
- **THEN** the call executes and returns the same result as with the context manager disabled
